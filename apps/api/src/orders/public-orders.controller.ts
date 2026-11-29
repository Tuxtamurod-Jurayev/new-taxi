import { BadRequestException, Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { normalizePhone } from '../auth/auth.service';
import { geocodeAddress, reverseGeocode } from '../common/geo';
import { DatabaseService } from '../database/database.service';
import { FinanceService } from '../finance/finance.service';
import { OrdersService } from './orders.service';

/**
 * Public / guest endpoints for the Customer Android app:
 * Customers do NOT need to register or verify OTP — they only provide a contact phone number when ordering.
 */
@Controller('api/public')
export class PublicOrdersController {
  constructor(
    @Inject(OrdersService) private readonly ordersService: OrdersService,
    @Inject(FinanceService) private readonly financeService: FinanceService,
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  @Get('tariffs')
  getTariffs() {
    return this.ordersService.getActiveTariffs();
  }

  @Get('geocode')
  geocode(@Query('q') q: string) {
    return geocodeAddress(q);
  }

  @Get('reverse-geocode')
  async reverse(@Query('lat') lat: string, @Query('lng') lng: string) {
    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      throw new BadRequestException('Koordinatalar noto‘g‘ri');
    }
    const address = await reverseGeocode(parsedLat, parsedLng);
    return { address, lat: parsedLat, lng: parsedLng };
  }

  @Get('nearby-drivers')
  getNearbyDrivers(@Query('lat') lat?: string, @Query('lng') lng?: string) {
    const parsedLat = lat !== undefined ? Number(lat) : undefined;
    const parsedLng = lng !== undefined ? Number(lng) : undefined;
    return this.ordersService.getNearbyDrivers(parsedLat, parsedLng);
  }

  @Post('estimate')
  estimate(
    @Body()
    body: {
      pickupLat: number;
      pickupLng: number;
      dropoffLat: number;
      dropoffLng: number;
      tariffId?: string;
    },
  ) {
    return this.ordersService.estimateFare(body);
  }

  @Post('guest/session')
  createOrRestoreGuestSession(@Body() body: { deviceId: string }) {
    return this.ordersService.ensureAnonymousGuestSession(body.deviceId);
  }

  @Post('orders')
  createGuestOrder(@Body() body: any) {
    return this.ordersService.createGuestOrder(body);
  }

  @Get('orders/:id')
  getGuestOrder(@Param('id') id: string, @Query('phone') phone: string) {
    return this.ordersService.getGuestOrder(id, phone);
  }

  @Post('orders/:id/cancel')
  cancelGuestOrder(
    @Param('id') id: string,
    @Body() body: { phone: string; reason?: string },
  ) {
    return this.ordersService.cancelGuestOrder(id, body.phone, body.reason);
  }

  @Get('debts')
  getGuestDebts(@Query('phone') rawPhone: string) {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new BadRequestException("Telefon raqami noto‘g‘ri");
    const user = this.database.db
      .prepare(`SELECT id FROM users WHERE phone = ?`)
      .get(phone) as { id: string } | undefined;
    if (!user) return { total_unpaid: 0, debts: [], transactions: [] };
    return this.financeService.getCustomerDebtsByUserId(user.id);
  }

  @Post('debts/pay')
  payGuestDebts(
    @Body() body: { phone: string; debtId?: string; paymentMethod?: string },
  ) {
    const phone = normalizePhone(body.phone);
    if (!phone) throw new BadRequestException("Telefon raqami noto‘g‘ri");
    const user = this.database.db
      .prepare(`SELECT id FROM users WHERE phone = ?`)
      .get(phone) as { id: string } | undefined;
    if (!user) throw new BadRequestException("Mijoz topilmadi");
    return this.financeService.payCustomerDebtsByUserId(user.id, body);
  }
}
