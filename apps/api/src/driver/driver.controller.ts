import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, JwtPayload, Roles, RolesGuard } from '../common/auth.guard';
import { haversineKm } from '../common/geo';
import { DatabaseService } from '../database/database.service';
import { TaxiGateway } from '../realtime/taxi.gateway';

@Controller('api/driver')
@UseGuards(AuthGuard, RolesGuard)
@Roles('driver')
export class DriverController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(TaxiGateway) private readonly gateway: TaxiGateway,
  ) {}

  @Get('stats')
  getStats(@Req() req: { user: JwtPayload }) {
    const driver = this.database.db
      .prepare(
        `SELECT d.*, v.brand, v.model, v.plate_number, v.color, dl.lat, dl.lng, dl.heading
         FROM drivers d
         LEFT JOIN vehicles v ON v.driver_id = d.id
         LEFT JOIN driver_locations dl ON dl.driver_id = d.id
         WHERE d.user_id = ?`,
      )
      .get(req.user.sub) as any;

    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');
    const dailyRow = this.database.db
      .prepare(
        `SELECT COUNT(*) as today_trips,
                COALESCE(SUM(COALESCE(p.amount, t.final_price, o.estimated_price, 0)), 0) as today_earnings
         FROM orders o
         LEFT JOIN trips t ON t.order_id = o.id
         LEFT JOIN payments p ON p.order_id = o.id AND p.status = 'paid'
         WHERE o.driver_id = ?
           AND o.status = 'completed'
           AND date(COALESCE(t.ended_at, o.updated_at, o.created_at)) = date('now')`,
      )
      .get(driver.id) as { today_trips: number; today_earnings: number } | undefined;

    let allowedTariffs: string[] = ['tar_standard', 'tar_comfort'];
    try {
      const parsed = JSON.parse(String(driver.allowed_tariffs || '["tar_standard","tar_comfort"]'));
      if (Array.isArray(parsed) && parsed.length > 0) allowedTariffs = parsed;
    } catch {
      // ignore
    }

    return {
      ...driver,
      today_trips: Number(dailyRow?.today_trips || 0),
      today_earnings: Number(dailyRow?.today_earnings || 0),
      preferred_tariff: driver.preferred_tariff || 'all',
      allowed_tariffs: allowedTariffs,
    };
  }

  @Put('tariff')
  setPreferredTariff(
    @Req() req: { user: JwtPayload },
    @Body() body: { preferredTariff: string },
  ) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE user_id = ?`)
      .get(req.user.sub) as any;
    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');
    let allowedTariffs: string[] = ['tar_standard', 'tar_comfort'];
    try {
      const parsed = JSON.parse(String(driver.allowed_tariffs || '["tar_standard","tar_comfort"]'));
      if (Array.isArray(parsed) && parsed.length > 0) allowedTariffs = parsed;
    } catch {
      // ignore
    }
    const requested = body?.preferredTariff;
    const next =
      requested === 'all'
        ? 'all'
        : allowedTariffs.includes(requested)
          ? requested
          : allowedTariffs[0];
    this.database.db
      .prepare(`UPDATE drivers SET preferred_tariff = ? WHERE id = ?`)
      .run(next, driver.id);
    return { ok: true, preferred_tariff: next, allowed_tariffs: allowedTariffs };
  }

  @Post('online')
  setOnline(
    @Req() req: { user: JwtPayload },
    @Body() body: { isOnline: boolean },
  ) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE user_id = ?`)
      .get(req.user.sub) as any;
    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');
    if (driver.verification_status !== 'approved') {
      throw new ForbiddenException('Haydovchi akkaunti hali tasdiqlanmagan');
    }

    const next = body?.isOnline ? 1 : 0;
    this.database.db
      .prepare(`UPDATE drivers SET is_online = ? WHERE id = ?`)
      .run(next, driver.id);
    return { ok: true, is_online: next };
  }

  @Post('toggle-online')
  toggleOnline(@Req() req: { user: JwtPayload }, @Body() body: { isOnline?: boolean }) {
    return this.setOnline(req, { isOnline: Boolean(body?.isOnline) });
  }

  @Put('vehicle')
  updateVehicle(
    @Req() req: { user: JwtPayload },
    @Body()
    body: { brand: string; model: string; plate_number: string; color: string },
  ) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE user_id = ?`)
      .get(req.user.sub) as any;
    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');

    this.database.db
      .prepare(
        `UPDATE vehicles SET brand = ?, model = ?, plate_number = ?, color = ? WHERE driver_id = ?`,
      )
      .run(
        body.brand?.trim(),
        body.model?.trim(),
        body.plate_number?.trim(),
        body.color?.trim(),
        driver.id,
      );

    return this.getStats(req);
  }

  @Post('location')
  updateLocation(
    @Req() req: { user: JwtPayload },
    @Body() body: { lat: number; lng: number; heading?: number; accuracy?: number; speed?: number },
  ) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE user_id = ?`)
      .get(req.user.sub) as any;
    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');

    const acc = Number(body.accuracy ?? 10);
    if (acc > 100) {
      return { ok: false, reason: 'low_accuracy' };
    }

    const prevLoc = this.database.db
      .prepare(`SELECT lat, lng, updated_at FROM driver_locations WHERE driver_id = ?`)
      .get(driver.id) as { lat: number; lng: number; updated_at: string } | undefined;

    if (prevLoc && prevLoc.updated_at) {
      const elapsedHr = Math.max(
        1 / 3600,
        (Date.now() - Date.parse(prevLoc.updated_at + 'Z')) / 3600000,
      );
      const jumpKm = haversineKm(prevLoc.lat, prevLoc.lng, body.lat, body.lng);
      if (jumpKm > 1 && jumpKm / elapsedHr > 180) {
        return { ok: false, reason: 'gps_spoof_or_jump' };
      }
    }

    this.database.db
      .prepare(
        `INSERT INTO driver_locations (driver_id, lat, lng, heading, accuracy, speed, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(driver_id) DO UPDATE SET
           lat = excluded.lat,
           lng = excluded.lng,
           heading = excluded.heading,
           accuracy = excluded.accuracy,
           speed = excluded.speed,
           updated_at = datetime('now')`,
      )
      .run(driver.id, body.lat, body.lng, body.heading ?? 0, acc, Number(body.speed ?? 0));

    const activeOrder = this.database.db
      .prepare(
        `SELECT o.id, c.user_id as customer_user_id
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         WHERE o.driver_id = ? AND o.status IN ('accepted', 'arriving', 'arrived', 'waiting', 'in_progress')
         LIMIT 1`,
      )
      .get(driver.id) as { id: string; customer_user_id: string } | undefined;

    this.gateway.emitDriverLocation({
      driverId: driver.id,
      lat: body.lat,
      lng: body.lng,
      heading: body.heading ?? 0,
      orderId: activeOrder?.id || null,
      customerUserId: activeOrder?.customer_user_id || null,
    });

    return { ok: true };
  }
}
