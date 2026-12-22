import { Body, Controller, Get, Inject, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, JwtPayload, Roles, RolesGuard } from '../common/auth.guard';
import { OrdersService, OrderStatus } from './orders.service';

@Controller('api/orders')
@UseGuards(AuthGuard, RolesGuard)
export class OrdersController {
  constructor(@Inject(OrdersService) private readonly ordersService: OrdersService) {}

  @Get('tariffs')
  getTariffs() {
    return this.ordersService.getActiveTariffs();
  }

  @Get('settings')
  getSettings() {
    return this.ordersService.getPlatformSettings();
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

  @Roles('customer')
  @Post()
  createOrder(@Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.ordersService.createOrder(req.user.sub, body);
  }

  @Roles('driver')
  @Get('available')
  getAvailable(@Req() req: { user: JwtPayload }) {
    return this.ordersService.getAvailableOrders(req.user.sub);
  }

  @Get('my')
  getMyOrders(@Req() req: { user: JwtPayload }) {
    const role = req.user.activeRole === 'driver' ? 'driver' : 'customer';
    return this.ordersService.getMyOrders(req.user.sub, role);
  }

  @Get(':id')
  getOrder(@Param('id') id: string, @Req() req: { user: JwtPayload }) {
    return this.ordersService.getOrderForUser(id, req.user.sub, req.user.activeRole);
  }

  @Roles('driver')
  @Post(':id/accept')
  acceptOrder(@Param('id') id: string, @Req() req: { user: JwtPayload }) {
    return this.ordersService.acceptOrder(id, req.user.sub);
  }

  @Roles('driver')
  @Post(':id/reject')
  rejectOrder(@Param('id') id: string, @Req() req: { user: JwtPayload }) {
    return this.ordersService.rejectOrderOffer(id, req.user.sub);
  }

  @Post(':id/status')
  transitionStatus(
    @Param('id') id: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { status: OrderStatus; lat?: number; lng?: number; reason?: string },
  ) {
    return this.ordersService.transitionStatus(
      id,
      req.user.sub,
      req.user.activeRole,
      body.status,
      { lat: body.lat, lng: body.lng, reason: body.reason },
    );
  }

  @Roles('driver')
  @Post('trips/:tripId/locations/sync')
  syncTripLocations(
    @Param('tripId') tripId: string,
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      points: Array<{ lat: number; lng: number; accuracy?: number; recordedAt?: string }>;
    },
  ) {
    return this.ordersService.syncTripLocations(tripId, req.user.sub, body.points || []);
  }

  @Roles('driver')
  @Post(':id/locations')
  syncOrderLocations(
    @Param('id') orderId: string,
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      points: Array<{ lat: number; lng: number; accuracy?: number; recordedAt?: string }>;
    },
  ) {
    return this.ordersService.syncTripLocationsByOrder(orderId, req.user.sub, body.points || []);
  }

  @Post(':id/pay')
  confirmPayment(
    @Param('id') id: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { method?: 'cash' | 'card' },
  ) {
    return this.ordersService.confirmPayment(id, req.user.sub, body.method);
  }

  @Roles('customer')
  @Post(':id/rate')
  rateOrder(
    @Param('id') id: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { score: number; comment?: string },
  ) {
    return this.ordersService.rateOrder(id, req.user.sub, body.score, body.comment);
  }

  @Post(':id/complaint')
  submitComplaint(
    @Param('id') id: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { subject: string; description: string },
  ) {
    return this.ordersService.submitComplaint(
      id,
      req.user.sub,
      body.subject,
      body.description,
    );
  }

  @Get(':id/chat')
  getChat(@Param('id') id: string, @Req() req: { user: JwtPayload }) {
    return this.ordersService.getChatMessages(id, req.user.sub);
  }

  @Post(':id/chat')
  sendChat(
    @Param('id') id: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { message: string },
  ) {
    return this.ordersService.sendChatMessage(
      id,
      req.user.sub,
      req.user.activeRole,
      body.message,
    );
  }

  @Post(':id/call')
  initiateCall(@Param('id') id: string, @Req() req: { user: JwtPayload }) {
    return this.ordersService.initiateMaskedCall(id, req.user.sub);
  }
}
