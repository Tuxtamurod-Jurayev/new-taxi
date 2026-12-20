import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AuthGuard, JwtPayload, Roles, RolesGuard } from '../common/auth.guard';
import { DatabaseService, hashPassword, uid } from '../database/database.service';
import { normalizePhone } from '../auth/auth.service';
import { OrdersService } from '../orders/orders.service';

@Controller('api/admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(OrdersService) private readonly ordersService: OrdersService,
  ) {}

  private logAction(
    adminId: string,
    action: string,
    targetType: string,
    targetId: string,
    details?: any,
  ) {
    this.database.db
      .prepare(
        `INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        uid('alog'),
        adminId,
        action,
        targetType,
        targetId,
        details ? JSON.stringify(details) : null,
      );
  }

  @Get('dashboard')
  getDashboard() {
    const db = this.database.db;
    const totalCustomers = (
      db.prepare(`SELECT COUNT(*) as c FROM customers`).get() as { c: number }
    ).c;
    const totalDrivers = (
      db.prepare(`SELECT COUNT(*) as c FROM drivers`).get() as { c: number }
    ).c;
    const onlineDrivers = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM drivers WHERE is_online = 1 AND verification_status = 'approved'`,
        )
        .get() as { c: number }
    ).c;
    const offlineDrivers = Math.max(0, totalDrivers - onlineDrivers);
    const activeOrders = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM orders WHERE status NOT IN ('completed', 'cancelled')`,
        )
        .get() as { c: number }
    ).c;
    const completedOrders = (
      db
        .prepare(`SELECT COUNT(*) as c FROM orders WHERE status = 'completed'`)
        .get() as { c: number }
    ).c;
    const cancelledOrders = (
      db
        .prepare(`SELECT COUNT(*) as c FROM orders WHERE status = 'cancelled'`)
        .get() as { c: number }
    ).c;
    const todayRevenue = (
      db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) as s FROM payments WHERE status = 'paid' AND date(created_at) = date('now')`,
        )
        .get() as { s: number }
    ).s;
    const totalRevenue = (
      db
        .prepare(`SELECT COALESCE(SUM(amount), 0) as s FROM payments WHERE status = 'paid'`)
        .get() as { s: number }
    ).s;

    const liveDrivers = db
      .prepare(
        `SELECT d.id, d.is_online, d.is_busy, d.rating, u.first_name, u.last_name, u.phone,
                v.brand, v.model, v.plate_number, v.color, dl.lat, dl.lng
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         LEFT JOIN vehicles v ON v.driver_id = d.id
         LEFT JOIN driver_locations dl ON dl.driver_id = d.id
         WHERE dl.lat IS NOT NULL`,
      )
      .all();

    return {
      kpis: {
        totalCustomers,
        totalDrivers,
        onlineDrivers,
        offlineDrivers,
        activeOrders,
        completedOrders,
        cancelledOrders,
        todayRevenue,
        totalRevenue,
      },
      liveDrivers,
    };
  }

  @Get('drivers')
  getDrivers() {
    const rows = this.database.db
      .prepare(
        `SELECT d.*, u.first_name, u.last_name, u.phone, u.is_blocked,
                v.brand, v.model, v.plate_number, v.color
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         LEFT JOIN vehicles v ON v.driver_id = d.id
         ORDER BY d.created_at DESC`,
      )
      .all() as any[];
    return rows.map((r) => ({
      ...r,
      allowed_tariffs: this.parseAllowedTariffs(r.allowed_tariffs),
    }));
  }

  private parseAllowedTariffs(raw: any): string[] {
    if (Array.isArray(raw)) return raw;
    try {
      const parsed = JSON.parse(String(raw || '["tar_standard"]'));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // ignore
    }
    return ['tar_standard'];
  }

  @Put('drivers/:id/tariffs')
  updateDriverTariffs(
    @Req() req: { user: JwtPayload },
    @Param('id') id: string,
    @Body() body: { allowedTariffs: string[] },
  ) {
    const valid = ['tar_standard', 'tar_comfort', 'tar_business'];
    const filtered = (Array.isArray(body?.allowedTariffs) ? body.allowedTariffs : []).filter((t) =>
      valid.includes(t),
    );
    const next = filtered.length > 0 ? filtered : ['tar_standard'];
    this.database.db
      .prepare(`UPDATE drivers SET allowed_tariffs = ? WHERE id = ?`)
      .run(JSON.stringify(next), id);
    this.logAction(req.user.sub, 'update_driver_tariffs', 'driver', id, { allowedTariffs: next });
    return { ok: true, allowed_tariffs: next };
  }

  @Post('drivers/generate-credentials')
  generateDriverCredentials() {
    const suffix = Math.floor(10000 + Math.random() * 89999);
    const username = `drv_${suffix}`;
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#';
    let password = '';
    for (let i = 0; i < 10; i++) {
      password += chars[Math.floor(Math.random() * chars.length)];
    }
    return { username, password };
  }

  @Post('drivers')
  createDriver(
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      phone: string;
      firstName: string;
      lastName: string;
      username?: string;
      password?: string;
      passportNumber?: string;
      licenseNumber?: string;
      serviceType?: 'passenger' | 'cargo';
      brandId?: string;
      modelId?: string;
      trimId?: string;
      year?: number;
      colorId?: string;
      brand?: string;
      model?: string;
      plateNumber: string;
      color?: string;
      vehiclePhoto?: string;
      documentPhoto?: string;
      initialBalance?: number;
      putOnline?: boolean;
      maxDevices?: number;
      allowedTariffs?: string[];
    },
  ) {
    const phone = normalizePhone(body.phone);
    if (!phone || !body.firstName || !body.lastName || !body.plateNumber) {
      throw new BadRequestException("Haydovchi va avtomobil ma'lumotlari to'liq emas");
    }

    const creds = this.generateDriverCredentials();
    const username = (body.username || creds.username).trim();
    const rawPassword = (body.password || creds.password).trim();
    if (!username || !rawPassword) {
      throw new BadRequestException('Haydovchi login va paroli bo‘sh bo‘lmasligi kerak');
    }
    const existingUsername = this.database.db
      .prepare(`SELECT id FROM driver_accounts WHERE LOWER(username) = LOWER(?)`)
      .get(username) as { id: string } | undefined;
    if (existingUsername) {
      throw new BadRequestException(`"${username}" logini allaqachon band. Boshqa login kiriting.`);
    }
    const passwordHash = hashPassword(rawPassword);

    let brandName = body.brand || 'Chevrolet';
    let modelName = body.model || 'Cobalt';
    let colorName = body.color || 'Oq';

    if (body.brandId) {
      const b = this.database.db
        .prepare(`SELECT name FROM vehicle_brands WHERE id = ?`)
        .get(body.brandId) as { name: string } | undefined;
      if (b) brandName = b.name;
    }
    if (body.modelId) {
      const m = this.database.db
        .prepare(`SELECT name FROM vehicle_models WHERE id = ?`)
        .get(body.modelId) as { name: string } | undefined;
      if (m) modelName = m.name;
    }
    if (body.colorId) {
      const c = this.database.db
        .prepare(`SELECT name_uz FROM vehicle_colors WHERE id = ?`)
        .get(body.colorId) as { name_uz: string } | undefined;
      if (c) colorName = c.name_uz;
    }

    let user = this.database.db
      .prepare(`SELECT * FROM users WHERE phone = ?`)
      .get(phone) as any;

    if (!user) {
      const userId = uid('usr');
      this.database.db
        .prepare(
          `INSERT INTO users (id, phone, first_name, last_name, password_hash) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(userId, phone, body.firstName.trim(), body.lastName.trim(), passwordHash);
      user = { id: userId };
    }

    const driverRole = this.database.db
      .prepare(`SELECT id FROM roles WHERE name = 'driver'`)
      .get() as { id: number };
    this.database.db
      .prepare(`INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`)
      .run(user.id, driverRole.id);

    const existingDrv = this.database.db
      .prepare(`SELECT id FROM drivers WHERE user_id = ?`)
      .get(user.id) as { id: string } | undefined;
    if (existingDrv) {
      throw new BadRequestException("Bu foydalanuvchi allaqachon haydovchi sifatida ro'yxatdan o'tgan");
    }

    const driverId = uid('drv');
    const serviceType = body.serviceType === 'cargo' ? 'cargo' : 'passenger';
    const isOnline = body.putOnline ? 1 : 0;
    const validTariffs = ['tar_standard', 'tar_comfort', 'tar_business'];
    const pickedTariffs = (Array.isArray(body.allowedTariffs) ? body.allowedTariffs : []).filter((t) =>
      validTariffs.includes(t),
    );
    const allowedTariffsJson = JSON.stringify(
      pickedTariffs.length > 0 ? pickedTariffs : ['tar_standard'],
    );

    this.database.db
      .prepare(
        `INSERT INTO drivers (id, user_id, passport_number, license_number, service_type, allowed_tariffs, verification_status, is_online, is_busy)
         VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, 0)`,
      )
      .run(
        driverId,
        user.id,
        body.passportNumber || 'AA0000000',
        body.licenseNumber || 'DL000000',
        serviceType,
        allowedTariffsJson,
        isOnline,
      );

    this.database.db
      .prepare(
        `INSERT INTO vehicles (id, driver_id, brand, model, plate_number, color)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(uid('veh'), driverId, brandName, modelName, body.plateNumber.trim(), colorName);

    this.database.db
      .prepare(
        `INSERT INTO driver_vehicles (id, driver_id, brand_id, model_id, trim_id, year, color_id, plate_number, vehicle_photo, document_photo, verification_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved')`,
      )
      .run(
        uid('dveh'),
        driverId,
        body.brandId || null,
        body.modelId || null,
        body.trimId || null,
        body.year || new Date().getFullYear(),
        body.colorId || null,
        body.plateNumber.trim(),
        body.vehiclePhoto || null,
        body.documentPhoto || null,
      );

    const contactCfg = this.database.db
      .prepare(`SELECT * FROM admin_contact_settings WHERE id = 'default'`)
      .get() as any;

    this.database.db
      .prepare(
        `INSERT INTO driver_accounts (id, driver_id, username, password_hash, account_status, must_change_password, max_devices)
         VALUES (?, ?, ?, ?, 'active', ?, ?)`,
      )
      .run(
        uid('dacc'),
        driverId,
        username,
        passwordHash,
        contactCfg?.require_password_change_on_first_login ? 1 : 0,
        Number(body.maxDevices || contactCfg?.default_max_devices || 1),
      );

    this.database.db
      .prepare(
        `INSERT INTO driver_locations (driver_id, lat, lng, heading) VALUES (?, 41.3111, 69.2797, 0)`,
      )
      .run(driverId);

    const initialBalance = Math.max(0, Math.round(Number(body.initialBalance ?? 20000)));
    this.database.db
      .prepare(
        `INSERT OR IGNORE INTO driver_wallets (id, driver_id, balance, reserved_balance, currency, status)
         VALUES (?, ?, ?, 0, 'UZS', 'active')`,
      )
      .run(uid('wal'), driverId, initialBalance);

    this.logAction(req.user.sub, 'create_driver', 'driver', driverId, {
      phone,
      username,
      serviceType,
      isOnline,
    });
    return { ok: true, driverId, credentials: { username, password: rawPassword } };
  }

  @Post('drivers/:id/line')
  toggleDriverLine(
    @Param('id') driverId: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { isOnline: boolean },
  ) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE id = ?`)
      .get(driverId) as any;
    if (!driver) throw new BadRequestException('Haydovchi topilmadi');
    if (body.isOnline && driver.verification_status !== 'approved') {
      throw new BadRequestException('Haydovchi avval tasdiqlanishi kerak');
    }
    const nextOnline = body.isOnline ? 1 : 0;
    this.database.db
      .prepare(`UPDATE drivers SET is_online = ? WHERE id = ?`)
      .run(nextOnline, driverId);
    this.logAction(req.user.sub, nextOnline ? 'driver_line_on' : 'driver_line_off', 'driver', driverId);
    return { ok: true, is_online: nextOnline };
  }

  @Post('drivers/:id/verify')
  verifyDriver(
    @Param('id') driverId: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { status: 'approved' | 'rejected' | 'blocked' },
  ) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE id = ?`)
      .get(driverId) as any;
    if (!driver) throw new BadRequestException('Haydovchi topilmadi');

    const isOnline = body.status === 'approved' ? driver.is_online : 0;
    this.database.db
      .prepare(`UPDATE drivers SET verification_status = ?, is_online = ? WHERE id = ?`)
      .run(body.status, isOnline, driverId);

    this.database.db
      .prepare(
        `UPDATE driver_documents SET status = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE driver_id = ?`,
      )
      .run(body.status === 'approved' ? 'approved' : 'rejected', req.user.sub, driverId);

    this.logAction(req.user.sub, `driver_${body.status}`, 'driver', driverId, body);
    return { ok: true, driverId, verification_status: body.status };
  }

  @Get('customers')
  getCustomers() {
    return this.database.db
      .prepare(
        `SELECT c.*, u.first_name, u.last_name, u.phone, u.is_blocked, u.created_at as user_created_at
         FROM customers c
         JOIN users u ON u.id = c.user_id
         ORDER BY c.created_at DESC`,
      )
      .all();
  }

  @Post('customers/:userId/block')
  blockCustomer(
    @Param('userId') userId: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { blocked: boolean },
  ) {
    this.database.db
      .prepare(`UPDATE users SET is_blocked = ? WHERE id = ?`)
      .run(body.blocked ? 1 : 0, userId);
    this.logAction(
      req.user.sub,
      body.blocked ? 'block_customer' : 'unblock_customer',
      'user',
      userId,
      body,
    );
    return { ok: true };
  }

  @Get('complaints')
  getComplaints() {
    return this.database.db
      .prepare(
        `SELECT cmp.*, u.first_name, u.last_name, u.phone
         FROM complaints cmp
         JOIN users u ON u.id = cmp.user_id
         ORDER BY cmp.created_at DESC`,
      )
      .all();
  }

  @Post('complaints/:id/resolve')
  resolveComplaint(@Param('id') id: string, @Req() req: { user: JwtPayload }) {
    this.database.db
      .prepare(`UPDATE complaints SET status = 'resolved' WHERE id = ?`)
      .run(id);
    this.logAction(req.user.sub, 'resolve_complaint', 'complaint', id);
    return { ok: true };
  }

  @Get('orders')
  getOrders(@Query('status') status?: string) {
    const sql = status
      ? `SELECT o.id FROM orders o WHERE o.status = ? ORDER BY o.created_at DESC LIMIT 100`
      : `SELECT o.id FROM orders o ORDER BY o.created_at DESC LIMIT 100`;
    const rows = (
      status ? this.database.db.prepare(sql).all(status) : this.database.db.prepare(sql).all()
    ) as Array<{ id: string }>;
    return rows.map((r) => this.ordersService.getOrderDetails(r.id));
  }

  @Post('orders/:id/cancel')
  cancelOrder(
    @Param('id') orderId: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { reason?: string },
  ) {
    const res = this.ordersService.transitionStatus(
      orderId,
      req.user.sub,
      'admin',
      'cancelled',
      { reason: body.reason || 'Administrator tomonidan bekor qilindi' },
    );
    this.logAction(req.user.sub, 'cancel_order', 'order', orderId, body);
    return res;
  }

  @Post('orders/:id/reassign')
  reassignOrder(
    @Param('id') orderId: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { driverId: string },
  ) {
    const order = this.database.db
      .prepare(`SELECT * FROM orders WHERE id = ?`)
      .get(orderId) as any;
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE id = ? AND verification_status = 'approved'`)
      .get(body.driverId) as any;
    if (!order || !driver) throw new BadRequestException("Buyurtma yoki haydovchi topilmadi");

    if (order.driver_id) {
      this.database.db
        .prepare(`UPDATE drivers SET is_busy = 0 WHERE id = ?`)
        .run(order.driver_id);
    }
    this.database.db
      .prepare(
        `UPDATE orders SET driver_id = ?, status = CASE WHEN status = 'searching' THEN 'accepted' ELSE status END, updated_at = datetime('now') WHERE id = ?`,
      )
      .run(driver.id, orderId);
    this.database.db
      .prepare(`UPDATE drivers SET is_busy = 1 WHERE id = ?`)
      .run(driver.id);

    this.logAction(req.user.sub, 'reassign_order', 'order', orderId, body);
    return this.ordersService.getOrderDetails(orderId);
  }

  @Get('tariffs')
  getTariffs() {
    return this.database.db.prepare(`SELECT * FROM tariffs ORDER BY base_fare ASC`).all();
  }

  @Put('tariffs/:id')
  updateTariff(
    @Param('id') id: string,
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      base_fare: number;
      included_km?: number;
      per_km_rate: number;
      min_fare: number;
      free_wait_seconds: number;
      wait_rate_per_min: number;
      idle_wait_rate_per_min?: number;
      cancel_fee: number;
    },
  ) {
    this.database.db
      .prepare(
        `UPDATE tariffs
         SET base_fare = ?, included_km = COALESCE(?, included_km), per_km_rate = ?, min_fare = ?, free_wait_seconds = ?, wait_rate_per_min = ?, idle_wait_rate_per_min = COALESCE(?, idle_wait_rate_per_min), cancel_fee = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(
        body.base_fare,
        body.included_km ?? null,
        body.per_km_rate,
        body.min_fare,
        body.free_wait_seconds,
        body.wait_rate_per_min,
        body.idle_wait_rate_per_min ?? null,
        body.cancel_fee,
        id,
      );
    this.logAction(req.user.sub, 'update_tariff', 'tariff', id, body);
    return this.database.db.prepare(`SELECT * FROM tariffs WHERE id = ?`).get(id);
  }

  @Get('reports')
  getReports() {
    const db = this.database.db;
    const daily = db
      .prepare(
        `SELECT date(created_at) as period, COUNT(*) as trips, COALESCE(SUM(amount), 0) as revenue
         FROM payments WHERE status = 'paid'
         GROUP BY date(created_at) ORDER BY period DESC LIMIT 14`,
      )
      .all();

    const topDrivers = db
      .prepare(
        `SELECT d.id, u.first_name, u.last_name, d.total_trips, d.total_earnings, d.rating
         FROM drivers d JOIN users u ON u.id = d.user_id
         ORDER BY d.total_trips DESC LIMIT 10`,
      )
      .all();

    const topCustomers = db
      .prepare(
        `SELECT c.id, u.first_name, u.last_name, c.total_orders, c.rating
         FROM customers c JOIN users u ON u.id = c.user_id
         ORDER BY c.total_orders DESC LIMIT 10`,
      )
      .all();

    return { daily, topDrivers, topCustomers };
  }

  @Get('reports/export')
  exportReports(@Res() res: Response) {
    const rows = this.database.db
      .prepare(
        `SELECT o.id, o.status, o.pickup_address, o.dropoff_address, o.estimated_distance_km,
                COALESCE(t.final_price, o.estimated_price) as final_price,
                o.payment_method, o.created_at
         FROM orders o
         LEFT JOIN trips t ON t.order_id = o.id
         ORDER BY o.created_at DESC`,
      )
      .all() as any[];

    const header = 'ID,Status,Pickup,Dropoff,Distance_KM,Price_UZS,Payment,Created_At';
    const csvLines = rows.map((r) =>
      [
        r.id,
        r.status,
        `"${String(r.pickup_address).replace(/"/g, '""')}"`,
        `"${String(r.dropoff_address).replace(/"/g, '""')}"`,
        r.estimated_distance_km,
        r.final_price,
        r.payment_method,
        r.created_at,
      ].join(','),
    );
    const csv = [header, ...csvLines].join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="yagona-taxi-report.csv"');
    res.send('\uFEFF' + csv);
  }

  @Get('logs')
  getLogs() {
    return this.database.db
      .prepare(
        `SELECT l.*, u.first_name, u.last_name
         FROM admin_logs l
         JOIN users u ON u.id = l.admin_id
         ORDER BY l.created_at DESC LIMIT 50`,
      )
      .all();
  }

  @Get('settings')
  getSettings() {
    return this.database.db
      .prepare(`SELECT * FROM notification_settings WHERE id = 'default'`)
      .get();
  }

  @Put('settings')
  updateSettings(@Req() req: { user: JwtPayload }, @Body() body: any) {
    this.database.db
      .prepare(
        `UPDATE notification_settings
         SET sound_enabled = ?, vibration_enabled = ?, repeat_interval_sec = ?,
             chat_enabled = ?, call_enabled = ?, cargo_enabled = ?,
             gps_calc_enabled = ?, route_mode = ?
         WHERE id = 'default'`,
      )
      .run(
        body.sound_enabled ? 1 : 0,
        body.vibration_enabled ? 1 : 0,
        Number(body.repeat_interval_sec || 8),
        body.chat_enabled ? 1 : 0,
        body.call_enabled ? 1 : 0,
        body.cargo_enabled ? 1 : 0,
        body.gps_calc_enabled ? 1 : 0,
        body.route_mode || 'alternative',
      );
    this.logAction(req.user.sub, 'update_settings', 'settings', 'default', body);
    return this.getSettings();
  }

  @Get('cargo-orders')
  getCargoOrders() {
    return this.database.db
      .prepare(
        `SELECT co.*, cv.name as vehicle_name, cu.first_name as customer_name
         FROM cargo_orders co
         JOIN cargo_vehicles cv ON cv.id = co.vehicle_type_id
         JOIN customers c ON c.id = co.customer_id
         JOIN users cu ON cu.id = c.user_id
         ORDER BY co.created_at DESC LIMIT 50`,
      )
      .all();
  }

  @Get('cargo-vehicles')
  getCargoVehicles() {
    return this.database.db.prepare(`SELECT * FROM cargo_vehicles ORDER BY capacity_kg ASC`).all();
  }

  @Put('cargo-vehicles/:id')
  updateCargoVehicle(
    @Param('id') id: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { base_fare: number; per_km_rate: number; capacity_kg: number; is_active: boolean },
  ) {
    this.database.db
      .prepare(
        `UPDATE cargo_vehicles SET base_fare = ?, per_km_rate = ?, capacity_kg = ?, is_active = ? WHERE id = ?`,
      )
      .run(body.base_fare, body.per_km_rate, body.capacity_kg, body.is_active ? 1 : 0, id);
    this.logAction(req.user.sub, 'update_cargo_vehicle', 'cargo_vehicle', id, body);
    return this.database.db.prepare(`SELECT * FROM cargo_vehicles WHERE id = ?`).get(id);
  }

  @Get('dispatch-settings')
  getDispatchSettings() {
    return this.database.db
      .prepare(`SELECT * FROM dispatch_settings WHERE id = 'default'`)
      .get();
  }

  @Put('dispatch-settings')
  updateDispatchSettings(
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      first_driver_timeout_sec?: number;
      next_driver_interval_sec?: number;
      first_radius_km?: number;
      next_radius_km?: number;
      batch_size?: number;
      max_search_sec?: number;
      gps_freshness_sec?: number;
      sort_by?: 'road_distance' | 'eta';
    },
  ) {
    const cur = this.getDispatchSettings() as any;
    this.database.db
      .prepare(
        `UPDATE dispatch_settings
         SET first_driver_timeout_sec = ?,
             next_driver_interval_sec = ?,
             first_radius_km = ?,
             next_radius_km = ?,
             batch_size = ?,
             max_search_sec = ?,
             gps_freshness_sec = ?,
             sort_by = ?
         WHERE id = 'default'`,
      )
      .run(
        Math.max(5, Number(body.first_driver_timeout_sec ?? cur.first_driver_timeout_sec ?? 10)),
        Math.max(5, Number(body.next_driver_interval_sec ?? cur.next_driver_interval_sec ?? 10)),
        Math.max(0.5, Number(body.first_radius_km ?? cur.first_radius_km ?? 3)),
        Math.max(1, Number(body.next_radius_km ?? cur.next_radius_km ?? 10)),
        Math.max(1, Number(body.batch_size ?? cur.batch_size ?? 1)),
        Math.max(30, Number(body.max_search_sec ?? cur.max_search_sec ?? 180)),
        Math.max(15, Number(body.gps_freshness_sec ?? cur.gps_freshness_sec ?? 120)),
        body.sort_by === 'eta' ? 'eta' : 'road_distance',
      );
    this.logAction(req.user.sub, 'update_dispatch_settings', 'dispatch_settings', 'default', body);
    return this.getDispatchSettings();
  }

  @Get('driver-accounts')
  getDriverAccounts() {
    return this.database.db
      .prepare(
        `SELECT d.id as driver_id, d.allowed_tariffs, d.preferred_tariff, u.first_name, u.last_name, u.phone, u.is_blocked,
                da.username, da.account_status, da.last_login_at, da.max_devices,
                v.brand, v.model, v.color, v.plate_number,
                COALESCE(w.balance, 0) as balance,
                (SELECT ds.device_id FROM driver_sessions ds WHERE ds.driver_id = d.id AND ds.session_status = 'active' ORDER BY ds.created_at DESC LIMIT 1) as active_device_id,
                (SELECT COUNT(*) FROM driver_sessions ds WHERE ds.driver_id = d.id AND ds.session_status = 'active') as active_sessions_count
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         LEFT JOIN driver_accounts da ON da.driver_id = d.id
         LEFT JOIN vehicles v ON v.driver_id = d.id
         LEFT JOIN driver_wallets w ON w.driver_id = d.id
         ORDER BY d.created_at DESC`,
      )
      .all()
      .map((r: any) => ({ ...r, allowed_tariffs: this.parseAllowedTariffs(r.allowed_tariffs) }));
  }

  @Post('driver-accounts/:driverId/reactivate')
  reactivateDriverAccount(
    @Param('driverId') driverId: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { resetPassword?: boolean },
  ) {
    const db = this.database.db;
    const drv = db.prepare(`SELECT * FROM drivers WHERE id = ?`).get(driverId) as any;
    if (!drv) throw new BadRequestException('Haydovchi topilmadi');

    db.prepare(`UPDATE users SET is_blocked = 0 WHERE id = ?`).run(drv.user_id);
    db.prepare(`UPDATE drivers SET verification_status = 'approved' WHERE id = ?`).run(driverId);

    let newPassword: string | null = null;
    if (body?.resetPassword) {
      const creds = this.generateDriverCredentials();
      newPassword = creds.password;
      db.prepare(
        `UPDATE driver_accounts SET account_status = 'active', last_login_at = NULL, password_hash = ? WHERE driver_id = ?`,
      ).run(hashPassword(newPassword), driverId);
    } else {
      db.prepare(
        `UPDATE driver_accounts SET account_status = 'active', last_login_at = NULL WHERE driver_id = ?`,
      ).run(driverId);
    }

    this.logAction(req.user.sub, 'reactivate_driver_account', 'driver', driverId, {
      resetPassword: Boolean(body?.resetPassword),
    });
    return { ok: true, newPassword };
  }

  @Post('driver-accounts/:driverId/revoke-sessions')
  revokeDriverSessions(@Param('driverId') driverId: string, @Req() req: { user: JwtPayload }) {
    this.database.db
      .prepare(
        `UPDATE driver_sessions SET session_status = 'revoked', revoked_at = datetime('now')
         WHERE driver_id = ? AND session_status = 'active'`,
      )
      .run(driverId);
    this.logAction(req.user.sub, 'revoke_driver_sessions', 'driver', driverId);
    return { ok: true };
  }

  @Get('contact-settings')
  getContactSettings() {
    return this.database.db
      .prepare(`SELECT * FROM admin_contact_settings WHERE id = 'default'`)
      .get();
  }

  @Put('contact-settings')
  updateContactSettings(
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      support_phone?: string;
      telegram_url?: string;
      support_page_url?: string;
      require_password_change_on_first_login?: boolean;
      default_max_devices?: number;
    },
  ) {
    const cur = this.getContactSettings() as any;
    this.database.db
      .prepare(
        `UPDATE admin_contact_settings
         SET support_phone = ?, telegram_url = ?, support_page_url = ?, require_password_change_on_first_login = ?, default_max_devices = ?
         WHERE id = 'default'`,
      )
      .run(
        body.support_phone || cur?.support_phone || '+998901000001',
        body.telegram_url || cur?.telegram_url || 'https://t.me/yagonataxi_admin',
        body.support_page_url || cur?.support_page_url || 'https://yagonataxi.uz/support',
        body.require_password_change_on_first_login !== undefined
          ? body.require_password_change_on_first_login
            ? 1
            : 0
          : cur?.require_password_change_on_first_login ?? 0,
        Math.max(1, Number(body.default_max_devices ?? cur?.default_max_devices ?? 1)),
      );
    this.logAction(req.user.sub, 'update_contact_settings', 'admin_contact_settings', 'default', body);
    return this.getContactSettings();
  }

  @Get('system/monitoring')
  getSystemMonitoring() {
    const db = this.database.db;
    const onlineDrivers = (
      db.prepare(`SELECT COUNT(*) as c FROM drivers WHERE is_online = 1`).get() as { c: number }
    ).c;
    const searchingOrders = (
      db.prepare(`SELECT COUNT(*) as c FROM orders WHERE status = 'searching'`).get() as {
        c: number;
      }
    ).c;
    const inProgressTrips = (
      db.prepare(`SELECT COUNT(*) as c FROM orders WHERE status = 'in_progress'`).get() as {
        c: number;
      }
    ).c;
    const notificationsSent = (
      db.prepare(`SELECT COUNT(*) as c FROM notification_logs`).get() as { c: number }
    ).c;
    const integrity = (db.prepare(`PRAGMA integrity_check`).get() as any)?.integrity_check || 'ok';

    return {
      uptimeSeconds: Math.floor(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      onlineDrivers,
      searchingOrders,
      inProgressTrips,
      notificationsSent,
      dbIntegrity: integrity,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('system/backup')
  createDatabaseBackup(@Req() req: { user: JwtPayload }) {
    const backupDir = join(process.cwd(), 'data', 'backups');
    if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true });
    const filename = `yagona_backup_${Date.now()}.sqlite`;
    const targetPath = join(backupDir, filename);

    this.database.db.exec(`VACUUM INTO '${targetPath.replace(/'/g, "''")}'`);
    const verifyDb = new DatabaseSync(targetPath);
    const check = (verifyDb.prepare(`PRAGMA integrity_check`).get() as any)?.integrity_check;
    verifyDb.close();

    const sizeBytes = statSync(targetPath).size;
    this.logAction(req.user.sub, 'create_db_backup', 'system', filename, { sizeBytes, check });
    return { ok: true, filename, sizeBytes, integrity: check };
  }
}
