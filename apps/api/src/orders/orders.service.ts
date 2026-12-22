import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { DatabaseService, hashPassword, uid } from '../database/database.service';
import { JWT_SECRET } from '../common/auth.guard';
import { normalizePhone } from '../auth/auth.service';
import {
  calculateFare,
  computeIdleWaitCharge,
  computeWaitingCharge,
  estimateRoadDistanceKm,
  evaluateGpsPoint,
  fetchRoadRoutes,
  haversineKm,
  TariffSnapshot,
} from '../common/geo';
import { FinanceService, INSUFFICIENT_BALANCE_MSG } from '../finance/finance.service';
import { TaxiGateway } from '../realtime/taxi.gateway';

export type OrderStatus =
  | 'searching'
  | 'accepted'
  | 'arriving'
  | 'arrived'
  | 'waiting'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  searching: ['accepted', 'cancelled'],
  accepted: ['arriving', 'arrived', 'cancelled'],
  arriving: ['arrived', 'cancelled'],
  arrived: ['waiting', 'in_progress', 'cancelled'],
  waiting: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

@Injectable()
export class OrdersService implements OnModuleDestroy {
  private readonly dispatchTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(TaxiGateway) private readonly gateway: TaxiGateway,
    @Optional() @Inject(FinanceService) private readonly finance?: FinanceService,
  ) {}

  onModuleDestroy() {
    for (const timer of this.dispatchTimers.values()) {
      clearTimeout(timer);
    }
    this.dispatchTimers.clear();
  }

  private clearDispatchTimer(orderId: string) {
    const existing = this.dispatchTimers.get(orderId);
    if (existing) {
      clearTimeout(existing);
      this.dispatchTimers.delete(orderId);
    }
  }

  getDispatchSettings() {
    return (
      (this.database.db
        .prepare(`SELECT * FROM dispatch_settings WHERE id = 'default'`)
        .get() as any) || {
        id: 'default',
        first_driver_timeout_sec: 10,
        next_driver_interval_sec: 10,
        first_radius_km: 3,
        next_radius_km: 10,
        batch_size: 1,
        max_search_sec: 180,
        gps_freshness_sec: 120,
        sort_by: 'road_distance',
      }
    );
  }

  getActiveTariffs() {
    return this.database.db
      .prepare(`SELECT * FROM tariffs WHERE is_active = 1 ORDER BY base_fare ASC`)
      .all();
  }

  getNearbyDrivers(lat?: number, lng?: number) {
    const drivers = this.database.db
      .prepare(
        `SELECT d.id as driver_id, d.rating, dl.lat, dl.lng, dl.heading,
                v.brand, v.model, v.plate_number, v.color,
                u.first_name as driver_name
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         JOIN driver_locations dl ON dl.driver_id = d.id
         LEFT JOIN vehicles v ON v.driver_id = d.id
         WHERE d.is_online = 1 AND d.is_busy = 0 AND d.verification_status = 'approved' AND d.service_type = 'passenger'`,
      )
      .all() as any[];

    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return drivers
        .map((d) => {
          const distanceKm = Number(
            haversineKm(lat as number, lng as number, d.lat, d.lng).toFixed(2),
          );
          const etaMinutes = Math.max(1, Math.round(distanceKm * 2.5));
          return { ...d, distanceKm, etaMinutes };
        })
        .sort((a, b) => a.distanceKm - b.distanceKm);
    }

    return drivers;
  }

  async estimateFare(body: {
    pickupLat: number;
    pickupLng: number;
    dropoffLat: number;
    dropoffLng: number;
    tariffId?: string;
  }) {
    const tariff = (this.database.db
      .prepare(`SELECT * FROM tariffs WHERE id = ? AND is_active = 1`)
      .get(body.tariffId || 'tar_standard') ||
      this.database.db
        .prepare(`SELECT * FROM tariffs WHERE is_active = 1 LIMIT 1`)
        .get()) as TariffSnapshot | undefined;

    if (!tariff) throw new NotFoundException('Faol tarif topilmadi');

    const roadRoutes = await fetchRoadRoutes(
      body.pickupLat,
      body.pickupLng,
      body.dropoffLat,
      body.dropoffLng,
    );

    const routes = roadRoutes.map((r) => ({
      ...r,
      estimatedPrice: calculateFare(tariff, r.distanceKm, 0),
    }));

    return {
      tariff,
      distanceKm: routes[0].distanceKm,
      durationMin: routes[0].durationMin,
      estimatedPrice: routes[0].estimatedPrice,
      routes,
    };
  }

  getOrderForUser(orderId: string, userId: string, role: string) {
    if (role !== 'admin') {
      this.assertOrderParticipant(orderId, userId);
    }
    return this.getOrderDetails(orderId);
  }

  getOrderDetails(orderId: string) {
    const order = this.database.db
      .prepare(
        `SELECT o.*,
                cu.id as customer_user_id, cu.first_name as customer_first_name, cu.last_name as customer_last_name, cu.phone as customer_phone, c.rating as customer_rating,
                du.id as driver_user_id, du.first_name as driver_first_name, du.last_name as driver_last_name, du.phone as driver_phone, d.rating as driver_rating,
                v.brand as vehicle_brand, v.model as vehicle_model, v.plate_number as vehicle_plate, v.color as vehicle_color,
                dl.lat as driver_lat, dl.lng as driver_lng, dl.heading as driver_heading,
                t.id as trip_id, t.distance_km as trip_distance_km, t.duration_seconds as trip_duration_seconds, t.final_price as trip_final_price, t.started_at as trip_started_at, t.ended_at as trip_ended_at,
                p.status as payment_status, p.amount as payment_amount, p.method as payment_method_actual,
                r.score as rating_score, r.comment as rating_comment
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         JOIN users cu ON cu.id = c.user_id
         LEFT JOIN drivers d ON d.id = o.driver_id
         LEFT JOIN users du ON du.id = d.user_id
         LEFT JOIN vehicles v ON v.driver_id = d.id
         LEFT JOIN driver_locations dl ON dl.driver_id = d.id
         LEFT JOIN trips t ON t.order_id = o.id
         LEFT JOIN payments p ON p.order_id = o.id
         LEFT JOIN ratings r ON r.order_id = o.id
         WHERE o.id = ?`,
      )
      .get(orderId) as any;

    if (!order) throw new NotFoundException('Buyurtma topilmadi');
    if (
      order.driver_lat != null &&
      order.driver_lng != null &&
      Math.abs(order.driver_lat - 41.3111) < 0.0005 &&
      Math.abs(order.driver_lng - 69.2797) < 0.0005 &&
      estimateRoadDistanceKm(41.3111, 69.2797, order.pickup_lat, order.pickup_lng) > 50
    ) {
      order.driver_lat = null;
      order.driver_lng = null;
    }
    order.tariff_snapshot = JSON.parse(order.tariff_snapshot);
    if (order.selected_route_geometry) {
      try {
        order.selected_route_geometry = JSON.parse(order.selected_route_geometry);
      } catch {
        order.selected_route_geometry = null;
      }
    }
    order.history = this.database.db
      .prepare(
        `SELECT * FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC`,
      )
      .all(orderId);

    const waitSession = this.database.db
      .prepare(`SELECT * FROM waiting_sessions WHERE order_id = ?`)
      .get(orderId) as any;

    if (waitSession) {
      if (!waitSession.ended_at && ['arrived', 'waiting'].includes(order.status)) {
        const elapsedSec = Math.max(
          0,
          Math.floor((Date.now() - Date.parse(waitSession.arrived_at)) / 1000),
        );
        const calc = computeWaitingCharge(
          {
            free_wait_seconds: waitSession.free_wait_seconds,
            wait_rate_per_min: waitSession.wait_rate_per_min,
          },
          elapsedSec,
        );
        order.waiting_info = {
          arrived_at: waitSession.arrived_at,
          free_wait_seconds: waitSession.free_wait_seconds,
          wait_rate_per_min: waitSession.wait_rate_per_min,
          elapsed_seconds: elapsedSec,
          free_remaining_seconds: Math.max(0, waitSession.free_wait_seconds - elapsedSec),
          paid_minutes: calc.paidMinutes,
          current_waiting_charge: calc.waitingFee,
        };
      } else {
        order.waiting_info = {
          arrived_at: waitSession.arrived_at,
          free_wait_seconds: waitSession.free_wait_seconds,
          wait_rate_per_min: waitSession.wait_rate_per_min,
          elapsed_seconds: 0,
          free_remaining_seconds: 0,
          paid_minutes: waitSession.paid_minutes,
          current_waiting_charge: waitSession.total_charge,
        };
      }
    }
    if (order.status === 'in_progress' && order.trip_id) {
      const tripRow = this.database.db
        .prepare(`SELECT * FROM trips WHERE id = ?`)
        .get(order.trip_id) as any;
      if (tripRow) {
        const lastMoved = tripRow.last_moved_at || tripRow.started_at;
        const currentStopSec = Math.max(
          0,
          Math.floor((Date.now() - Date.parse(lastMoved)) / 1000),
        );
        const totalIdleSec = Number(tripRow.idle_wait_seconds || 0) + currentStopSec;
        const idleCalc = computeIdleWaitCharge(order.tariff_snapshot, totalIdleSec);
        order.trip_idle_minutes = idleCalc.idleMinutes;
        order.trip_idle_charge = idleCalc.idleFee;
        order.trip_final_price = calculateFare(
          order.tariff_snapshot,
          Number(tripRow.distance_km),
          Number(tripRow.waiting_seconds),
          totalIdleSec,
        );
      }
    }
    return order;
  }

  async createOrder(
    userId: string,
    body: {
      pickupAddress: string;
      dropoffAddress?: string;
      pickupLat: number;
      pickupLng: number;
      dropoffLat?: number;
      dropoffLng?: number;
      destinationType?: 'standard' | 'open_trip';
      routeGeometry?: [number, number][];
      tariffId?: string;
      paymentMethod?: 'cash' | 'card';
      idempotencyKey?: string;
      customerPhone?: string;
    },
  ) {
    if (
      !Number.isFinite(body.pickupLat) ||
      !Number.isFinite(body.pickupLng) ||
      Math.abs(body.pickupLat) > 90 ||
      Math.abs(body.pickupLng) > 180
    ) {
      throw new BadRequestException("Boshlang'ich GPS koordinatalari noto'g'ri");
    }

    if (body.idempotencyKey) {
      const existingByKey = this.database.db
        .prepare(`SELECT id FROM orders WHERE id = ?`)
        .get(`ord_${body.idempotencyKey}`) as { id: string } | undefined;
      if (existingByKey) {
        return this.getOrderDetails(existingByKey.id);
      }
    }
    let customer = this.database.db
      .prepare(`SELECT * FROM customers WHERE user_id = ?`)
      .get(userId) as any;

    if (body.customerPhone && body.customerPhone.trim().length >= 7) {
      const cleaned = body.customerPhone.trim().replace(/[^\d+]/g, '');
      const existingOwner = this.database.db
        .prepare(`SELECT id FROM users WHERE phone = ? AND id != ?`)
        .get(cleaned, userId);
      if (!existingOwner) {
        this.database.db
          .prepare(`UPDATE users SET phone = ? WHERE id = ?`)
          .run(cleaned, userId);
      }
    }

    if (!customer) {
      const custId = uid('cust');
      this.database.db
        .prepare(`INSERT INTO customers (id, user_id) VALUES (?, ?)`)
        .run(custId, userId);
      customer = this.database.db
        .prepare(`SELECT * FROM customers WHERE id = ?`)
        .get(custId);
    }

    const activeExisting = this.database.db
      .prepare(
        `SELECT id FROM orders WHERE customer_id = ? AND status NOT IN ('completed', 'cancelled')`,
      )
      .get(customer.id);
    if (activeExisting) {
      throw new ConflictException('Sizda hozirda faol buyurtma mavjud');
    }

    if (this.finance) {
      const unpaidDebt = this.finance.getCustomerUnpaidDebtTotal(customer.id);
      if (unpaidDebt > 0) {
        throw new ForbiddenException(
          `Sizda to‘lanmagan kutish qarzi mavjud (${unpaidDebt.toLocaleString('uz-UZ')} so‘m). Yangi buyurtma berishdan oldin qarzni to‘lang.`,
        );
      }
    }

    const isOpenTrip = body.destinationType === 'open_trip';
    const tariff = (this.database.db
      .prepare(`SELECT * FROM tariffs WHERE id = ? AND is_active = 1`)
      .get(body.tariffId || 'tar_standard') ||
      this.database.db
        .prepare(`SELECT * FROM tariffs WHERE is_active = 1 LIMIT 1`)
        .get()) as TariffSnapshot | undefined;
    if (!tariff) throw new NotFoundException('Faol tarif topilmadi');

    let distanceKm = 0;
    let estimatedPrice = tariff.base_fare;
    let dropoffAddress = body.dropoffAddress || 'Erkin yo‘nalish (GPS taksometr)';
    let dropoffLat = body.dropoffLat ?? body.pickupLat;
    let dropoffLng = body.dropoffLng ?? body.pickupLng;
    let routeGeomJson: string | null = null;

    if (!isOpenTrip) {
      const estimate = await this.estimateFare({
        pickupLat: body.pickupLat,
        pickupLng: body.pickupLng,
        dropoffLat,
        dropoffLng,
        tariffId: tariff.id,
      });
      distanceKm = estimate.distanceKm;
      estimatedPrice = estimate.estimatedPrice;
      const geom = body.routeGeometry || estimate.routes[0]?.geometry || null;
      if (geom) {
        routeGeomJson = JSON.stringify(geom);
      }
    }

    const orderId = body.idempotencyKey ? `ord_${body.idempotencyKey}` : uid('ord');
    const tariffSnapJson = JSON.stringify(tariff);

    const db = this.database.db;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const stillActive = db
        .prepare(
          `SELECT id FROM orders WHERE customer_id = ? AND status NOT IN ('completed', 'cancelled')`,
        )
        .get(customer.id);
      if (stillActive) {
        throw new ConflictException('Sizda hozirda faol buyurtma mavjud');
      }

      db.prepare(
        `INSERT INTO orders (
          id, customer_id, tariff_id, tariff_snapshot,
          pickup_address, dropoff_address,
          pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
          estimated_distance_km, estimated_price, destination_type, selected_route_geometry,
          payment_method, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'searching')`,
      ).run(
        orderId,
        customer.id,
        tariff.id,
        tariffSnapJson,
        body.pickupAddress,
        dropoffAddress,
        body.pickupLat,
        body.pickupLng,
        dropoffLat,
        dropoffLng,
        distanceKm,
        estimatedPrice,
        isOpenTrip ? 'open_trip' : 'standard',
        routeGeomJson,
        body.paymentMethod || 'cash',
      );

      if (!isOpenTrip && routeGeomJson) {
        db.prepare(
          `INSERT INTO route_history (id, order_id, route_type, distance_km, duration_min, geometry)
           VALUES (?, ?, 'primary', ?, ?, ?)`,
        ).run(
          uid('rt'),
          orderId,
          distanceKm,
          Math.max(1, Math.round(distanceKm * 2.4)),
          routeGeomJson,
        );
      }

      db.prepare(
        `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, note)
         VALUES (?, ?, NULL, 'searching', ?, ?)`,
      ).run(
        uid('osh'),
        orderId,
        userId,
        isOpenTrip ? 'Manzilsiz (open_trip) buyurtma yaratildi' : 'Buyurtma yaratildi',
      );

      db.prepare(`UPDATE customers SET total_orders = total_orders + 1 WHERE id = ?`).run(
        customer.id,
      );
      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // already rolled back
      }
      throw err;
    }

    const fullOrder = this.getOrderDetails(orderId);
    this.dispatchNextDriverBatch(orderId, true);
    return fullOrder;
  }

  dispatchNextDriverBatch(orderId: string, isFirst = false) {
    this.clearDispatchTimer(orderId);
    const db = this.database.db;
    const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as any;
    if (!order || order.status !== 'searching' || order.driver_id) return [];

    const settings = this.getDispatchSettings();
    const fullOrder = this.getOrderDetails(orderId);

    // Expire previous offered rows for this order
    const prevOffered = db
      .prepare(
        `SELECT dd.id, d.user_id FROM driver_dispatch dd
         JOIN drivers d ON d.id = dd.driver_id
         WHERE dd.order_id = ? AND dd.response_status = 'offered'`,
      )
      .all(orderId) as Array<{ id: string; user_id: string }>;
    for (const prev of prevOffered) {
      db.prepare(`UPDATE driver_dispatch SET response_status = 'timeout' WHERE id = ?`).run(prev.id);
      this.gateway.emitOrderOfferExpired(prev.user_id, orderId);
    }

    const candidates = db
      .prepare(
        `SELECT d.id, d.user_id, d.rating, d.allowed_tariffs, dl.lat, dl.lng, dl.updated_at as loc_updated_at
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         JOIN driver_locations dl ON dl.driver_id = d.id
         WHERE d.is_online = 1
           AND d.is_busy = 0
           AND d.verification_status = 'approved'
           AND d.service_type = 'passenger'
           AND (COALESCE(d.preferred_tariff, 'all') = 'all' OR d.preferred_tariff = ?)
           AND u.is_blocked = 0
           AND d.id NOT IN (SELECT driver_id FROM driver_dispatch WHERE order_id = ?)`,
      )
      .all(order.tariff_id, orderId) as Array<{
      id: string;
      user_id: string;
      rating: number;
      allowed_tariffs: string;
      lat: number;
      lng: number;
      loc_updated_at: string;
    }>;

    const freshnessMs = Math.max(30, Number(settings.gps_freshness_sec || 120)) * 1000;
    const nowMs = Date.now();
    const eligible = candidates
      .filter((c) => this.driverAllowsTariff(c.allowed_tariffs, order.tariff_id))
      .filter((c) => !this.finance || this.finance.canDriverAcceptOrders(c.id).allowed)
      .map((c) => {
        const roadKm = estimateRoadDistanceKm(
          c.lat,
          c.lng,
          order.pickup_lat,
          order.pickup_lng,
        );
        const etaMin = Math.max(1, Math.round(roadKm * 2.5));
        const locMs = c.loc_updated_at ? Date.parse(c.loc_updated_at) : nowMs;
        const isFresh = Number.isFinite(locMs) ? nowMs - locMs <= freshnessMs : true;
        const ratingBonus = (Number(c.rating || 5) - 4) * 0.25;
        const score = (settings.sort_by === 'eta' ? etaMin : roadKm) + (isFresh ? 0 : 15) - ratingBonus;
        return { ...c, roadKm, etaMin, isFresh, score };
      })
      .sort((a, b) => a.score - b.score);

    if (eligible.length === 0) {
      // Fallback: if no un-dispatched drivers right now, broadcast to drivers room so newly online drivers see it
      if (isFirst) {
        this.gateway.emitNewOrderToDrivers(fullOrder);
      }
      return [];
    }

    const batchSize = Math.max(1, Number(settings.batch_size || 1));
    const timeoutSec = Math.max(
      5,
      Number(isFirst ? settings.first_driver_timeout_sec : settings.next_driver_interval_sec) || 10,
    );
    const deadlineIso = new Date(Date.now() + timeoutSec * 1000).toISOString();
    const maxPosRow = db
      .prepare(`SELECT COALESCE(MAX(dispatch_position), 0) as m FROM driver_dispatch WHERE order_id = ?`)
      .get(orderId) as { m: number };
    let pos = Number(maxPosRow?.m || 0);

    const batch = eligible.slice(0, batchSize);
    for (const drv of batch) {
      pos += 1;
      db.prepare(
        `INSERT OR IGNORE INTO driver_dispatch (id, order_id, driver_id, dispatch_position, distance_km, eta_minutes, response_deadline, response_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'offered')`,
      ).run(uid('dd'), orderId, drv.id, pos, drv.roadKm, drv.etaMin, deadlineIso);

      this.gateway.emitOrderOfferToDriver(drv.user_id, {
        ...fullOrder,
        dispatch_position: pos,
        dispatch_distance_km: drv.roadKm,
        dispatch_eta_minutes: drv.etaMin,
        dispatch_deadline: deadlineIso,
      });
    }

    const timer = setTimeout(() => {
      try {
        this.dispatchNextDriverBatch(orderId, false);
      } catch {
        // ignore timer cleanup errors
      }
    }, timeoutSec * 1000);
    if (typeof timer.unref === 'function') timer.unref();
    this.dispatchTimers.set(orderId, timer);

    return batch;
  }

  rejectOrderOffer(orderId: string, userId: string) {
    const driver = this.database.db
      .prepare(`SELECT id FROM drivers WHERE user_id = ?`)
      .get(userId) as { id: string } | undefined;
    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');

    this.database.db
      .prepare(
        `UPDATE driver_dispatch SET response_status = 'rejected'
         WHERE order_id = ? AND driver_id = ? AND response_status = 'offered'`,
      )
      .run(orderId, driver.id);
    this.gateway.emitOrderOfferExpired(userId, orderId);

    this.dispatchNextDriverBatch(orderId, false);
    return { ok: true };
  }

  getAvailableOrders(userId: string) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE user_id = ?`)
      .get(userId) as any;
    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');
    if (driver.verification_status !== 'approved' || driver.service_type !== 'passenger') {
      return [];
    }
    if (this.finance && !this.finance.canDriverAcceptOrders(driver.id).allowed) {
      return [];
    }

    const prefTariff = driver.preferred_tariff || 'all';
    const rows = this.database.db
      .prepare(
        `SELECT o.*, cu.first_name as customer_first_name, cu.last_name as customer_last_name, c.rating as customer_rating,
                dd.response_status as dispatch_status, dd.response_deadline as dispatch_deadline
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         JOIN users cu ON cu.id = c.user_id
         LEFT JOIN driver_dispatch dd ON dd.order_id = o.id AND dd.driver_id = ?
         WHERE o.status = 'searching' AND o.driver_id IS NULL
           AND (COALESCE(?, 'all') = 'all' OR o.tariff_id = ?)
           AND (
             dd.response_status = 'offered'
             OR NOT EXISTS (
               SELECT 1 FROM driver_dispatch dd2 WHERE dd2.order_id = o.id AND dd2.response_status = 'offered'
             )
           )
         ORDER BY o.created_at DESC`,
      )
      .all(driver.id, prefTariff, prefTariff) as any[];

    return rows
      .filter((r) => this.driverAllowsTariff(driver.allowed_tariffs, r.tariff_id))
      .map((r) => ({ ...r, tariff_snapshot: JSON.parse(r.tariff_snapshot) }));
  }

  private driverAllowsTariff(rawAllowed: any, tariffId: string): boolean {
    if (!tariffId) return true;
    try {
      const parsed = Array.isArray(rawAllowed)
        ? rawAllowed
        : JSON.parse(String(rawAllowed || '["tar_standard","tar_comfort"]'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.includes(tariffId);
      }
    } catch {
      // ignore
    }
    return tariffId === 'tar_standard' || tariffId === 'tar_comfort';
  }

  getMyOrders(userId: string, role: 'customer' | 'driver') {
    if (role === 'driver') {
      const driver = this.database.db
        .prepare(`SELECT id FROM drivers WHERE user_id = ?`)
        .get(userId) as { id: string } | undefined;
      if (!driver) return [];
      const rows = this.database.db
        .prepare(
          `SELECT id FROM orders WHERE driver_id = ? ORDER BY created_at DESC LIMIT 30`,
        )
        .all(driver.id) as Array<{ id: string }>;
      return rows.map((r) => this.getOrderDetails(r.id));
    } else {
      const customer = this.database.db
        .prepare(`SELECT id FROM customers WHERE user_id = ?`)
        .get(userId) as { id: string } | undefined;
      if (!customer) return [];
      const rows = this.database.db
        .prepare(
          `SELECT id FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 30`,
        )
        .all(customer.id) as Array<{ id: string }>;
      return rows.map((r) => this.getOrderDetails(r.id));
    }
  }

  /**
   * ATOMIC ORDER ACCEPTANCE (Section 4.3 & 17.1)
   * Even if 20 drivers click "Accept" simultaneously, SQLite's serialized write transaction
   * with `WHERE id = ? AND status = 'searching' AND driver_id IS NULL` guarantees
   * that strictly ONE driver wins the order.
   */
  acceptOrder(orderId: string, userId: string) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE user_id = ?`)
      .get(userId) as any;

    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');
    if (driver.service_type !== 'passenger') {
      throw new ForbiddenException("Yuk haydovchisi yo'lovchi buyurtmasini qabul qila olmaydi");
    }
    if (driver.verification_status !== 'approved') {
      throw new ForbiddenException('Hujjatlaringiz hali administrator tomonidan tasdiqlanmagan');
    }
    if (!driver.is_online) {
      throw new BadRequestException("Buyurtma qabul qilish uchun 'Onlayn' holatiga o'ting");
    }
    if (driver.is_busy) {
      throw new ConflictException('Sizda hozirda faol buyurtma mavjud');
    }
    if (this.finance && !this.finance.canDriverAcceptOrders(driver.id).allowed) {
      throw new ForbiddenException(INSUFFICIENT_BALANCE_MSG);
    }

    const db = this.database.db;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const orderRow = db
        .prepare(`SELECT estimated_price FROM orders WHERE id = ?`)
        .get(orderId) as { estimated_price: number } | undefined;

      const result = db
        .prepare(
          `UPDATE orders
           SET driver_id = ?, status = 'accepted', updated_at = datetime('now')
           WHERE id = ? AND status = 'searching' AND driver_id IS NULL`,
        )
        .run(driver.id, orderId);

      if (result.changes === 0) {
        db.exec('ROLLBACK;');
        throw new ConflictException(
          'Bu buyurtma allaqachon boshqa haydovchi tomonidan qabul qilingan',
        );
      }

      if (this.finance && orderRow) {
        this.finance.reserveForOrder(driver.id, orderId, orderRow.estimated_price, true);
      }

      db.prepare(`UPDATE drivers SET is_busy = 1 WHERE id = ?`).run(driver.id);

      db.prepare(
        `UPDATE driver_dispatch
         SET response_status = CASE WHEN driver_id = ? THEN 'accepted' ELSE 'closed' END
         WHERE order_id = ?`,
      ).run(driver.id, orderId);

      db.prepare(
        `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, note)
         VALUES (?, ?, 'searching', 'accepted', ?, 'Haydovchi buyurtmani qabul qildi')`,
      ).run(uid('osh'), orderId, userId);

      db.exec('COMMIT;');
      this.clearDispatchTimer(orderId);
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // already rolled back
      }
      throw err;
    }

    const fullOrder = this.getOrderDetails(orderId);
    this.gateway.emitOrderClosedToDrivers(orderId, driver.id);
    this.gateway.emitOrderUpdated(fullOrder);
    return fullOrder;
  }

  /**
   * Server-enforced order status state machine (Section 7).
   */
  transitionStatus(
    orderId: string,
    userId: string,
    role: 'customer' | 'driver' | 'admin',
    targetStatus: OrderStatus,
    coords?: { lat?: number; lng?: number; reason?: string },
  ) {
    const order = this.database.db
      .prepare(`SELECT * FROM orders WHERE id = ?`)
      .get(orderId) as any;
    if (!order) throw new NotFoundException('Buyurtma topilmadi');

    const currentStatus = order.status as OrderStatus;
    if (!ALLOWED_TRANSITIONS[currentStatus]?.includes(targetStatus)) {
      throw new BadRequestException(
        `'${currentStatus}' holatidan '${targetStatus}' holatiga o'tib bo'lmaydi`,
      );
    }

    if (role === 'customer') {
      if (targetStatus !== 'cancelled') {
        throw new ForbiddenException('Mijoz faqat buyurtmani bekor qila oladi');
      }
      const customer = this.database.db
        .prepare(`SELECT id FROM customers WHERE user_id = ?`)
        .get(userId) as { id: string } | undefined;
      if (!customer || customer.id !== order.customer_id) {
        throw new ForbiddenException('Bu buyurtma sizga tegishli emas');
      }
    }

    if (role === 'driver') {
      const driver = this.database.db
        .prepare(`SELECT id FROM drivers WHERE user_id = ?`)
        .get(userId) as { id: string } | undefined;
      if (!driver || driver.id !== order.driver_id) {
        throw new ForbiddenException('Bu buyurtma sizga biriktirilmagan');
      }
    }

    const tariff: TariffSnapshot = JSON.parse(order.tariff_snapshot);
    const nowIso = new Date().toISOString();

    if (targetStatus === 'arrived') {
      const freeWaitEnds = new Date(
        Date.now() + tariff.free_wait_seconds * 1000,
      ).toISOString();
      this.database.db
        .prepare(
          `UPDATE orders SET status = 'waiting', arrived_at = ?, free_wait_ends_at = ?, updated_at = datetime('now') WHERE id = ?`,
        )
        .run(nowIso, freeWaitEnds, orderId);

      this.database.db
        .prepare(
          `INSERT OR IGNORE INTO waiting_sessions (id, order_id, driver_id, customer_id, arrived_at, free_wait_started_at, free_wait_seconds, wait_rate_per_min, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        )
        .run(
          uid('ws'),
          orderId,
          order.driver_id,
          order.customer_id,
          nowIso,
          nowIso,
          tariff.free_wait_seconds,
          tariff.wait_rate_per_min,
        );

      const custRow = this.database.db
        .prepare(`SELECT user_id FROM customers WHERE id = ?`)
        .get(order.customer_id) as { user_id: string } | undefined;
      if (custRow) {
        const drvInfo = this.database.db
          .prepare(
            `SELECT u.first_name, v.brand, v.model, v.plate_number, v.color
             FROM drivers d
             JOIN users u ON u.id = d.user_id
             LEFT JOIN vehicles v ON v.driver_id = d.id
             WHERE d.id = ?`,
          )
          .get(order.driver_id) as any;

        const carDesc = drvInfo
          ? `${drvInfo.color || ''} ${drvInfo.brand || ''} ${drvInfo.model || ''} (${drvInfo.plate_number || ''})`.trim()
          : '';
        const bodyText = carDesc
          ? `${carDesc} • 60 soniya bepul kutish boshlandi`
          : '60 soniya bepul kutish boshlandi';

        this.database.db
          .prepare(
            `INSERT INTO notification_logs (id, user_id, order_id, channel, title, body)
             VALUES (?, ?, ?, 'push', 'Avtomashina yetib keldi', ?)`,
          )
          .run(uid('nlog'), custRow.user_id, orderId, bodyText);

        this.gateway.emitCustomerNotification(custRow.user_id, {
          orderId,
          type: 'arrived',
          title: 'Avtomashina yetib keldi!',
          body: bodyText,
          arrivedAt: nowIso,
        });
      }

      this.database.db
        .prepare(
          `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, note)
           VALUES (?, ?, ?, 'arrived', ?, 'Haydovchi yetib keldi'),
                  (?, ?, 'arrived', 'waiting', ?, '60 soniya bepul kutish boshlandi')`,
        )
        .run(uid('osh'), orderId, currentStatus, userId, uid('osh'), orderId, userId);
    } else if (targetStatus === 'in_progress') {
      const startLat = coords?.lat ?? order.pickup_lat;
      const startLng = coords?.lng ?? order.pickup_lng;
      const waitingSeconds = order.arrived_at
        ? Math.max(0, Math.floor((Date.now() - Date.parse(order.arrived_at)) / 1000))
        : 0;

      const waitCalc = computeWaitingCharge(tariff, waitingSeconds);
      const waitSession = this.database.db
        .prepare(`SELECT id FROM waiting_sessions WHERE order_id = ?`)
        .get(orderId) as { id: string } | undefined;

      if (waitSession) {
        const paidWaitStartedAt =
          waitCalc.billableWaitSeconds > 0 && order.arrived_at
            ? new Date(Date.parse(order.arrived_at) + tariff.free_wait_seconds * 1000).toISOString()
            : null;
        this.database.db
          .prepare(
            `UPDATE waiting_sessions
             SET paid_wait_started_at = ?, ended_at = ?, billable_wait_seconds = ?, paid_minutes = ?, total_charge = ?, status = 'settled'
             WHERE id = ?`,
          )
          .run(
            paidWaitStartedAt,
            nowIso,
            waitCalc.billableWaitSeconds,
            waitCalc.paidMinutes,
            waitCalc.waitingFee,
            waitSession.id,
          );

        if (waitCalc.waitingFee > 0) {
          this.database.db
            .prepare(
              `INSERT INTO waiting_charges (id, order_id, session_id, paid_minutes, rate_per_min, amount)
               VALUES (?, ?, ?, ?, ?, ?)`,
            )
            .run(
              uid('wc'),
              orderId,
              waitSession.id,
              waitCalc.paidMinutes,
              tariff.wait_rate_per_min,
              waitCalc.waitingFee,
            );
        }
      }

      const initialPrice = calculateFare(tariff, 0, waitingSeconds);

      this.database.db
        .prepare(
          `UPDATE orders SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?`,
        )
        .run(orderId);

      this.database.db
        .prepare(
          `INSERT INTO trips (id, order_id, driver_id, customer_id, start_lat, start_lng, distance_km, waiting_seconds, idle_wait_seconds, idle_wait_charge, last_moved_at, final_price, started_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, 0, ?, ?, ?)`,
        )
        .run(
          uid('trip'),
          orderId,
          order.driver_id,
          order.customer_id,
          startLat,
          startLng,
          waitingSeconds,
          nowIso,
          initialPrice,
          nowIso,
        );

      this.database.db
        .prepare(
          `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, note)
           VALUES (?, ?, ?, 'in_progress', ?, ?)`,
        )
        .run(
          uid('osh'),
          orderId,
          currentStatus,
          userId,
          `Safar va taksometr boshlandi (Kutish: ${waitCalc.waitingFee} so'm)`,
        );
    } else if (targetStatus === 'completed') {
      const trip = this.database.db
        .prepare(`SELECT * FROM trips WHERE order_id = ?`)
        .get(orderId) as any;

      const endLat = coords?.lat ?? order.dropoff_lat;
      const endLng = coords?.lng ?? order.dropoff_lng;
      const distanceKm = trip ? Number(trip.distance_km) : order.estimated_distance_km;
      const waitingSeconds = trip ? Number(trip.waiting_seconds) : 0;
      const lastMoved = trip?.last_moved_at || trip?.started_at || nowIso;
      const currentStopSec = trip
        ? Math.max(0, Math.floor((Date.now() - Date.parse(lastMoved)) / 1000))
        : 0;
      const totalIdleSec = Number(trip?.idle_wait_seconds || 0) + currentStopSec;
      const idleCalc = computeIdleWaitCharge(tariff, totalIdleSec);
      const durationSeconds = trip
        ? Math.max(1, Math.floor((Date.now() - Date.parse(trip.started_at)) / 1000))
        : 0;
      const finalPrice = calculateFare(tariff, distanceKm, waitingSeconds, totalIdleSec);

      if (trip) {
        this.database.db
          .prepare(
            `UPDATE trips SET end_lat = ?, end_lng = ?, duration_seconds = ?, idle_wait_seconds = ?, idle_wait_charge = ?, final_price = ?, ended_at = ? WHERE id = ?`,
          )
          .run(
            endLat,
            endLng,
            durationSeconds,
            totalIdleSec,
            idleCalc.idleFee,
            finalPrice,
            nowIso,
            trip.id,
          );
      }

      this.database.db
        .prepare(
          `UPDATE orders SET status = 'completed', updated_at = datetime('now') WHERE id = ?`,
        )
        .run(orderId);

      this.database.db
        .prepare(
          `UPDATE drivers SET is_busy = 0, total_trips = total_trips + 1, daily_earnings = daily_earnings + ?, total_earnings = total_earnings + ? WHERE id = ?`,
        )
        .run(finalPrice, finalPrice, order.driver_id);

      this.database.db
        .prepare(
          `INSERT OR IGNORE INTO payments (id, order_id, amount, method, status)
           VALUES (?, ?, ?, ?, 'pending')`,
        )
        .run(uid('pay'), orderId, finalPrice, order.payment_method);

      this.database.db
        .prepare(
          `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, note)
           VALUES (?, ?, ?, 'completed', ?, ?)`,
        )
        .run(
          uid('osh'),
          orderId,
          currentStatus,
          userId,
          `Safar yakunlandi. Yakuniy narx: ${finalPrice} so'm`,
        );

      if (this.finance && order.driver_id) {
        this.finance.settleOrderCommission(orderId, order.driver_id, finalPrice);
      }
    } else if (targetStatus === 'cancelled') {
      let compensationAmount = 0;
      let billableWaitSeconds = 0;

      if (role === 'customer' && (currentStatus === 'arrived' || currentStatus === 'waiting') && order.arrived_at) {
        const waitingSeconds = Math.max(
          0,
          Math.floor((Date.now() - Date.parse(order.arrived_at)) / 1000),
        );
        const waitCalc = computeWaitingCharge(tariff, waitingSeconds);
        billableWaitSeconds = waitCalc.billableWaitSeconds;
        compensationAmount = waitCalc.waitingFee;

        const waitSession = this.database.db
          .prepare(`SELECT id FROM waiting_sessions WHERE order_id = ?`)
          .get(orderId) as { id: string } | undefined;

        if (waitSession) {
          const paidWaitStartedAt =
            billableWaitSeconds > 0
              ? new Date(Date.parse(order.arrived_at) + tariff.free_wait_seconds * 1000).toISOString()
              : null;
          this.database.db
            .prepare(
              `UPDATE waiting_sessions
               SET paid_wait_started_at = ?, ended_at = ?, billable_wait_seconds = ?, paid_minutes = ?, total_charge = ?, status = ?
               WHERE id = ?`,
            )
            .run(
              paidWaitStartedAt,
              nowIso,
              billableWaitSeconds,
              waitCalc.paidMinutes,
              compensationAmount,
              compensationAmount > 0 ? 'cancelled_debt' : 'cancelled_free',
              waitSession.id,
            );
        }

        if (compensationAmount > 0 && order.driver_id && this.finance) {
          this.finance.recordWaitingCancellationDebt({
            orderId,
            customerId: order.customer_id,
            driverId: order.driver_id,
            billableWaitSeconds,
            ratePerMin: tariff.wait_rate_per_min,
            amount: compensationAmount,
            reason: `Haydovchi yetib kelganidan keyin bekor qilindi (${billableWaitSeconds} soniya pullik kutish)`,
          });
        }
      }

      this.database.db
        .prepare(
          `UPDATE orders SET status = 'cancelled', cancelled_by = ?, cancel_reason = ?, updated_at = datetime('now') WHERE id = ?`,
        )
        .run(userId, coords?.reason || 'Foydalanuvchi tomonidan bekor qilindi', orderId);

      if (order.driver_id) {
        this.database.db
          .prepare(`UPDATE drivers SET is_busy = 0 WHERE id = ?`)
          .run(order.driver_id);
      }

      const cancelNote =
        compensationAmount > 0
          ? `${coords?.reason || 'Buyurtma bekor qilindi'} • Kutish kompensatsiyasi: ${compensationAmount} so'm (${billableWaitSeconds} s)`
          : coords?.reason || 'Buyurtma bekor qilindi';

      this.database.db
        .prepare(
          `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, note)
           VALUES (?, ?, ?, 'cancelled', ?, ?)`,
        )
        .run(uid('osh'), orderId, currentStatus, userId, cancelNote);

      this.finance?.releaseReservation(orderId);
    } else {
      this.database.db
        .prepare(
          `UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?`,
        )
        .run(targetStatus, orderId);

      this.database.db
        .prepare(
          `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(uid('osh'), orderId, currentStatus, targetStatus, userId);
    }

    const updated = this.getOrderDetails(orderId);
    this.gateway.emitOrderUpdated(updated);
    return updated;
  }

  /**
   * Records single or batched offline GPS points for an active trip.
   * Server validates accuracy, duplicates, and GPS jumps, and computes fare.
   */
  syncTripLocationsByOrder(
    orderId: string,
    userId: string,
    points: Array<{ lat: number; lng: number; accuracy?: number; recordedAt?: string }>,
  ) {
    const trip = this.database.db
      .prepare(`SELECT id FROM trips WHERE order_id = ? LIMIT 1`)
      .get(orderId) as { id: string } | undefined;
    if (!trip) {
      throw new NotFoundException('Safar topilmadi');
    }
    return this.syncTripLocations(trip.id, userId, points);
  }

  syncTripLocations(
    tripId: string,
    userId: string,
    points: Array<{ lat: number; lng: number; accuracy?: number; recordedAt?: string }>,
  ) {
    const trip = this.database.db
      .prepare(
        `SELECT t.*, o.tariff_snapshot, o.status as order_status, d.user_id as driver_user_id, c.user_id as customer_user_id
         FROM trips t
         JOIN orders o ON o.id = t.order_id
         JOIN drivers d ON d.id = t.driver_id
         JOIN customers c ON c.id = t.customer_id
         WHERE t.id = ?`,
      )
      .get(tripId) as any;

    if (!trip) throw new NotFoundException('Safar topilmadi');
    if (trip.driver_user_id !== userId) {
      throw new ForbiddenException('Faqat haydovchi safar koordinatalarini yuborishi mumkin');
    }
    if (trip.order_status !== 'in_progress') {
      throw new BadRequestException('Taksometr faqat safar davomida ishlaydi');
    }

    const lastAccepted = this.database.db
      .prepare(
        `SELECT lat, lng, accuracy, recorded_at as recordedAt
         FROM trip_locations WHERE trip_id = ? AND accepted = 1
         ORDER BY recorded_at DESC LIMIT 1`,
      )
      .get(tripId) as any;

    let prev = lastAccepted || {
      lat: trip.start_lat,
      lng: trip.start_lng,
      recordedAt: trip.started_at,
    };

    let addedKm = 0;
    let acceptedCount = 0;
    let rejectedCount = 0;

    const insertLoc = this.database.db.prepare(
      `INSERT INTO trip_locations (id, trip_id, lat, lng, accuracy, speed_kmh, accepted, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const pt of points) {
      const check = evaluateGpsPoint(prev, pt);
      insertLoc.run(
        uid('tloc'),
        tripId,
        pt.lat,
        pt.lng,
        pt.accuracy ?? 10,
        Number(check.speedKmh.toFixed(1)),
        check.accepted ? 1 : 0,
        pt.recordedAt || new Date().toISOString(),
      );

      if (check.accepted) {
        addedKm += check.deltaKm;
        prev = {
          lat: pt.lat,
          lng: pt.lng,
          accuracy: pt.accuracy ?? 10,
          recordedAt: pt.recordedAt || new Date().toISOString(),
        };
        acceptedCount++;
      } else {
        rejectedCount++;
      }
    }

    const newDistanceKm = Number((Number(trip.distance_km) + addedKm).toFixed(3));
    const tariff: TariffSnapshot = JSON.parse(trip.tariff_snapshot);
    const parseMs = (s?: string) => {
      if (!s) return Date.now();
      const norm = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? s.replace(' ', 'T') + 'Z' : s;
      const ms = Date.parse(norm);
      return Number.isFinite(ms) ? ms : Date.now();
    };

    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const lastMoved = trip.last_moved_at || trip.started_at;
    let totalIdleSec = Number(trip.idle_wait_seconds || 0);
    let nextLastMoved = lastMoved;

    if (addedKm > 0.005) {
      // Car moved: bank stop time only if genuinely stopped > 30s and reset last_moved_at
      const stopSec = Math.max(0, Math.floor((nowMs - parseMs(lastMoved)) / 1000));
      if (stopSec > 30) {
        totalIdleSec += stopSec;
      }
      nextLastMoved = nowIso;
    } else {
      const stopSec = Math.max(0, Math.floor((nowMs - parseMs(lastMoved)) / 1000));
      if (stopSec >= 5) {
        totalIdleSec += stopSec;
        nextLastMoved = nowIso;
      }
    }

    const idleCalc = computeIdleWaitCharge(tariff, totalIdleSec);
    const currentPrice = calculateFare(
      tariff,
      newDistanceKm,
      Number(trip.waiting_seconds),
      totalIdleSec,
    );
    const durationSeconds = Math.max(
      1,
      Math.floor((nowMs - parseMs(trip.started_at)) / 1000),
    );

    this.database.db
      .prepare(
        `UPDATE trips SET distance_km = ?, duration_seconds = ?, idle_wait_seconds = ?, idle_wait_charge = ?, last_moved_at = ?, final_price = ? WHERE id = ?`,
      )
      .run(
        newDistanceKm,
        durationSeconds,
        totalIdleSec,
        idleCalc.idleFee,
        nextLastMoved,
        currentPrice,
        tripId,
      );

    this.gateway.emitTripMeter({
      orderId: trip.order_id,
      tripId,
      distanceKm: newDistanceKm,
      currentPrice,
      durationSeconds,
      customerUserId: trip.customer_user_id,
      driverUserId: trip.driver_user_id,
    });

    return {
      tripId,
      acceptedCount,
      rejectedCount,
      distanceKm: newDistanceKm,
      currentPrice,
      durationSeconds,
    };
  }

  confirmPayment(orderId: string, userId: string, method?: 'cash' | 'card') {
    this.assertOrderParticipant(orderId, userId);
    const payment = this.database.db
      .prepare(`SELECT * FROM payments WHERE order_id = ?`)
      .get(orderId) as any;
    if (!payment) throw new NotFoundException("To'lov yozuvi topilmadi");

    // Idempotent: if already paid, return order without double-confirming
    if (payment.status === 'paid') {
      return this.getOrderDetails(orderId);
    }

    this.database.db
      .prepare(
        `UPDATE payments SET status = 'paid', method = COALESCE(?, method), confirmed_by = ?, updated_at = datetime('now') WHERE order_id = ? AND status != 'paid'`,
      )
      .run(method || null, userId, orderId);

    const updated = this.getOrderDetails(orderId);
    this.gateway.emitOrderUpdated(updated);
    return updated;
  }

  rateOrder(orderId: string, userId: string, score: number, comment?: string) {
    if (score < 1 || score > 5) {
      throw new BadRequestException("Reyting 1 dan 5 gacha bo'lishi kerak");
    }
    const order = this.database.db
      .prepare(
        `SELECT o.*, c.user_id as customer_user_id
         FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE o.id = ?`,
      )
      .get(orderId) as any;
    if (!order || !order.driver_id) {
      throw new NotFoundException('Yakunlangan buyurtma topilmadi');
    }
    if (order.customer_user_id !== userId) {
      throw new ForbiddenException('Faqat buyurtma egasi baholay oladi');
    }

    this.database.db
      .prepare(
        `INSERT INTO ratings (id, order_id, from_user_id, to_driver_id, score, comment)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(order_id) DO UPDATE SET score = excluded.score, comment = excluded.comment`,
      )
      .run(uid('rat'), orderId, userId, order.driver_id, score, comment || null);

    const avg = this.database.db
      .prepare(`SELECT AVG(score) as avg_score FROM ratings WHERE to_driver_id = ?`)
      .get(order.driver_id) as { avg_score: number };

    this.database.db
      .prepare(`UPDATE drivers SET rating = ? WHERE id = ?`)
      .run(Number((avg?.avg_score || 5).toFixed(2)), order.driver_id);

    const updated = this.getOrderDetails(orderId);
    this.gateway.emitOrderUpdated(updated);
    return updated;
  }

  submitComplaint(
    orderId: string,
    userId: string,
    subject: string,
    description: string,
  ) {
    if (!subject?.trim() || !description?.trim()) {
      throw new BadRequestException('Shikoyat mavzusi va matnini kiriting');
    }
    const id = uid('cmp');
    this.database.db
      .prepare(
        `INSERT INTO complaints (id, order_id, user_id, subject, description, status)
         VALUES (?, ?, ?, ?, ?, 'open')`,
      )
      .run(id, orderId, userId, subject.trim(), description.trim());
    return { ok: true, id };
  }

  private assertOrderParticipant(orderId: string, userId: string) {
    const order = this.database.db
      .prepare(
        `SELECT o.id, cu.id as customer_user_id, du.id as driver_user_id
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         JOIN users cu ON cu.id = c.user_id
         LEFT JOIN drivers d ON d.id = o.driver_id
         LEFT JOIN users du ON du.id = d.user_id
         WHERE o.id = ?`,
      )
      .get(orderId) as any;

    if (!order) throw new NotFoundException('Buyurtma topilmadi');
    if (order.customer_user_id !== userId && order.driver_user_id !== userId) {
      throw new ForbiddenException('Faqat buyurtma ishtirokchilari bog‘lana oladi');
    }
    if (order.status === 'in_progress' && order.trip_id) {
      const tripRow = this.database.db
        .prepare(`SELECT * FROM trips WHERE id = ?`)
        .get(order.trip_id) as any;
      if (tripRow) {
        const lastMoved = tripRow.last_moved_at || tripRow.started_at;
        const currentStopSec = Math.max(
          0,
          Math.floor((Date.now() - Date.parse(lastMoved)) / 1000),
        );
        const totalIdleSec = Number(tripRow.idle_wait_seconds || 0) + currentStopSec;
        const idleCalc = computeIdleWaitCharge(order.tariff_snapshot, totalIdleSec);
        order.trip_idle_minutes = idleCalc.idleMinutes;
        order.trip_idle_charge = idleCalc.idleFee;
        order.trip_final_price = calculateFare(
          order.tariff_snapshot,
          Number(tripRow.distance_km),
          Number(tripRow.waiting_seconds),
          totalIdleSec,
        );
      }
    }
    return order;
  }

  getChatMessages(orderId: string, userId: string) {
    this.assertOrderParticipant(orderId, userId);
    return this.database.db
      .prepare(
        `SELECT cm.*, u.first_name, u.last_name
         FROM chat_messages cm
         JOIN users u ON u.id = cm.sender_id
         WHERE cm.order_id = ?
         ORDER BY cm.created_at ASC`,
      )
      .all(orderId);
  }

  sendChatMessage(
    orderId: string,
    userId: string,
    role: string,
    message: string,
  ) {
    const order = this.assertOrderParticipant(orderId, userId);
    if (!message?.trim()) throw new BadRequestException('Xabar matni bo‘sh');

    const id = uid('msg');
    this.database.db
      .prepare(
        `INSERT INTO chat_messages (id, order_id, sender_id, sender_role, message)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, orderId, userId, role, message.trim());

    const created = this.database.db
      .prepare(
        `SELECT cm.*, u.first_name, u.last_name
         FROM chat_messages cm
         JOIN users u ON u.id = cm.sender_id
         WHERE cm.id = ?`,
      )
      .get(id);

    this.gateway.emitChatMessage(
      orderId,
      created,
      order.customer_user_id,
      order.driver_user_id,
    );
    return created;
  }

  initiateMaskedCall(orderId: string, userId: string) {
    const order = this.assertOrderParticipant(orderId, userId);
    const calleeId =
      order.customer_user_id === userId
        ? order.driver_user_id
        : order.customer_user_id;
    if (!calleeId) {
      throw new BadRequestException('Ikkinchi tomon hali biriktirilmagan');
    }

    const id = uid('call');
    this.database.db
      .prepare(
        `INSERT INTO call_logs (id, order_id, caller_id, callee_id, status)
         VALUES (?, ?, ?, ?, 'initiated')`,
      )
      .run(id, orderId, userId, calleeId);

    this.gateway.emitCallIncoming(orderId, {
      id,
      orderId,
      callerId: userId,
      calleeId,
      maskedNumber: '+998 71 200-**-**',
    });

    return { ok: true, id, maskedNumber: '+998 71 200-**-**' };
  }

  getPlatformSettings() {
    return this.database.db
      .prepare(`SELECT * FROM notification_settings WHERE id = 'default'`)
      .get();
  }

  ensureAnonymousGuestSession(deviceId: string) {
    if (!deviceId || deviceId.trim().length < 6) {
      throw new BadRequestException("Qurilma identifikatori noto‘g‘ri");
    }
    const deviceHash = createHash('sha256').update(deviceId.trim()).digest('hex');
    const db = this.database.db;

    let session = db
      .prepare(`SELECT * FROM guest_sessions WHERE device_id_hash = ?`)
      .get(deviceHash) as any;

    if (!session) {
      const shortHex = deviceHash.slice(0, 12);
      const userId = uid('usr_g');
      const custId = uid('cust_g');
      const guestId = uid('gst');
      const anonPhone = `guest_${shortHex}`;

      db.prepare(
        `INSERT INTO users (id, phone, first_name, last_name, password_hash)
         VALUES (?, ?, 'Mehmon', 'Mijoz', ?)`,
      ).run(userId, anonPhone, hashPassword(shortHex));

      const custRole = db.prepare(`SELECT id FROM roles WHERE name = 'customer'`).get() as
        | { id: number }
        | undefined;
      if (custRole) {
        db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(
          userId,
          custRole.id,
        );
      }

      db.prepare(`INSERT INTO customers (id, user_id) VALUES (?, ?)`).run(custId, userId);
      db.prepare(
        `INSERT INTO guest_sessions (id, device_id_hash, user_id, customer_id) VALUES (?, ?, ?, ?)`,
      ).run(guestId, deviceHash, userId, custId);

      session = db.prepare(`SELECT * FROM guest_sessions WHERE id = ?`).get(guestId);
    } else {
      db.prepare(`UPDATE guest_sessions SET last_seen_at = datetime('now') WHERE id = ?`).run(
        session.id,
      );
    }

    const token = jwt.sign(
      {
        sub: session.user_id,
        phone: `guest_${session.id}`,
        activeRole: 'customer',
        roles: ['customer'],
      },
      JWT_SECRET,
      { expiresIn: '90d' },
    );

    const activeRow = db
      .prepare(
        `SELECT id FROM orders WHERE customer_id = ? AND status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 1`,
      )
      .get(session.customer_id) as { id: string } | undefined;

    const unpaidDebt = this.finance ? this.finance.getCustomerUnpaidDebtTotal(session.customer_id) : 0;

    return {
      guestId: session.id,
      customerId: session.customer_id,
      userId: session.user_id,
      token,
      activeOrder: activeRow ? this.getOrderDetails(activeRow.id) : null,
      unpaidDebt,
    };
  }

  ensureGuestCustomerByPhone(rawPhone: string, firstName?: string) {
    const phone = normalizePhone(rawPhone);
    if (!phone) {
      throw new BadRequestException("Bog‘lanish uchun to‘g‘ri telefon raqamini kiriting");
    }

    const db = this.database.db;
    let user = db.prepare(`SELECT * FROM users WHERE phone = ?`).get(phone) as any;
    if (!user) {
      const userId = uid('usr');
      db.prepare(
        `INSERT INTO users (id, phone, first_name, last_name, password_hash)
         VALUES (?, ?, ?, '', ?)`,
      ).run(userId, phone, (firstName || 'Mijoz').trim(), hashPassword('123456'));
      user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId);
    }

    const custRole = db.prepare(`SELECT id FROM roles WHERE name = 'customer'`).get() as
      | { id: number }
      | undefined;
    if (custRole) {
      db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(
        user.id,
        custRole.id,
      );
    }

    let customer = db
      .prepare(`SELECT * FROM customers WHERE user_id = ?`)
      .get(user.id) as any;
    if (!customer) {
      const custId = uid('cust');
      db.prepare(`INSERT INTO customers (id, user_id) VALUES (?, ?)`).run(custId, user.id);
      customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(custId);
    }

    const token = jwt.sign(
      { sub: user.id, phone, activeRole: 'customer', roles: ['customer'] },
      JWT_SECRET,
      { expiresIn: '30d' },
    );
    return { userId: user.id, customerId: customer.id, phone, token };
  }

  async createGuestOrder(body: {
    phone: string;
    firstName?: string;
    pickupAddress: string;
    dropoffAddress?: string;
    pickupLat: number;
    pickupLng: number;
    dropoffLat?: number;
    dropoffLng?: number;
    tariffId?: string;
    destinationType?: 'standard' | 'open_trip';
    idempotencyKey?: string;
  }) {
    const guest = this.ensureGuestCustomerByPhone(body.phone, body.firstName);
    const order = await this.createOrder(guest.userId, {
      ...body,
      paymentMethod: 'cash',
    });
    return {
      order,
      customerToken: guest.token,
      phone: guest.phone,
    };
  }

  getGuestOrder(orderId: string, rawPhone: string) {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new BadRequestException("Telefon raqami noto‘g‘ri");
    const user = this.database.db
      .prepare(`SELECT id FROM users WHERE phone = ?`)
      .get(phone) as { id: string } | undefined;
    if (!user) throw new NotFoundException('Buyurtma topilmadi');
    return this.getOrderForUser(orderId, user.id, 'customer');
  }

  cancelGuestOrder(orderId: string, rawPhone: string, reason?: string) {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new BadRequestException("Telefon raqami noto‘g‘ri");
    const user = this.database.db
      .prepare(`SELECT id FROM users WHERE phone = ?`)
      .get(phone) as { id: string } | undefined;
    if (!user) throw new NotFoundException('Buyurtma topilmadi');
    const order = this.transitionStatus(orderId, user.id, 'customer', 'cancelled', { reason });
    const debt = this.finance ? this.finance.getCustomerDebtsByUserId(user.id) : null;
    return { order, debt };
  }
}
