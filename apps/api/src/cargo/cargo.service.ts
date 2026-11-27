import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DatabaseService, uid } from '../database/database.service';
import { estimateRoadDistanceKm } from '../common/geo';
import { FinanceService, INSUFFICIENT_BALANCE_MSG } from '../finance/finance.service';
import { TaxiGateway } from '../realtime/taxi.gateway';

@Injectable()
export class CargoService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(TaxiGateway) private readonly gateway: TaxiGateway,
    @Optional() @Inject(FinanceService) private readonly finance?: FinanceService,
  ) {}

  getVehicles() {
    return this.database.db
      .prepare(`SELECT * FROM cargo_vehicles WHERE is_active = 1 ORDER BY capacity_kg ASC`)
      .all();
  }

  getTypes() {
    return this.database.db.prepare(`SELECT * FROM cargo_types`).all();
  }

  getCargoDetails(id: string) {
    const row = this.database.db
      .prepare(
        `SELECT co.*, cv.name as vehicle_name, cv.capacity_kg,
                cu.id as customer_user_id, cu.first_name as customer_first_name, cu.phone as customer_phone,
                du.id as driver_user_id, du.first_name as driver_first_name, du.phone as driver_phone
         FROM cargo_orders co
         JOIN cargo_vehicles cv ON cv.id = co.vehicle_type_id
         JOIN customers c ON c.id = co.customer_id
         JOIN users cu ON cu.id = c.user_id
         LEFT JOIN drivers d ON d.id = co.driver_id
         LEFT JOIN users du ON du.id = d.user_id
         WHERE co.id = ?`,
      )
      .get(id);
    if (!row) throw new NotFoundException('Yuk buyurtmasi topilmadi');
    return row;
  }

  createCargoOrder(
    userId: string,
    body: {
      vehicleTypeId: string;
      cargoType: string;
      weightKg: number;
      dimensions?: string;
      notes?: string;
      receiverName: string;
      receiverPhone: string;
      pickupAddress: string;
      dropoffAddress: string;
      pickupLat: number;
      pickupLng: number;
      dropoffLat: number;
      dropoffLng: number;
      loaderNeeded?: boolean;
      floorCarry?: number;
    },
  ) {
    let customer = this.database.db
      .prepare(`SELECT * FROM customers WHERE user_id = ?`)
      .get(userId) as any;
    if (!customer) {
      const custId = uid('cust');
      this.database.db
        .prepare(`INSERT INTO customers (id, user_id) VALUES (?, ?)`)
        .run(custId, userId);
      customer = { id: custId };
    }

    const vehicle = this.database.db
      .prepare(`SELECT * FROM cargo_vehicles WHERE id = ? AND is_active = 1`)
      .get(body.vehicleTypeId) as any;
    if (!vehicle) throw new BadRequestException('Yuk transporti turi topilmadi');
    if (!Number.isFinite(body.weightKg) || body.weightKg <= 0) {
      throw new BadRequestException("Yuk og'irligi musbat son bo'lishi kerak");
    }
    if (body.weightKg > vehicle.capacity_kg) {
      throw new BadRequestException(
        `Tanlangan transport (${vehicle.name}) maksimal sig'imi ${vehicle.capacity_kg} kg`,
      );
    }

    const distanceKm = estimateRoadDistanceKm(
      body.pickupLat,
      body.pickupLng,
      body.dropoffLat,
      body.dropoffLng,
    );
    const extraLoader = body.loaderNeeded ? 30000 : 0;
    const extraFloor = (body.floorCarry || 0) * 5000;
    const extraWeight = body.weightKg > 500 ? 15000 : 0;
    const estimatedPrice = Math.round(
      (vehicle.base_fare + distanceKm * vehicle.per_km_rate + extraLoader + extraFloor + extraWeight) /
        100,
    ) * 100;

    const id = uid('crg');
    const deliveryOtp = String(Math.floor(1000 + Math.random() * 9000));

    this.database.db
      .prepare(
        `INSERT INTO cargo_orders (
          id, customer_id, vehicle_type_id, cargo_type, weight_kg, dimensions, notes,
          receiver_name, receiver_phone, pickup_address, dropoff_address,
          pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
          distance_km, estimated_price, loader_needed, floor_carry, delivery_otp, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'searching')`,
      )
      .run(
        id,
        customer.id,
        vehicle.id,
        body.cargoType,
        body.weightKg,
        body.dimensions || null,
        body.notes || null,
        body.receiverName,
        body.receiverPhone,
        body.pickupAddress,
        body.dropoffAddress,
        body.pickupLat,
        body.pickupLng,
        body.dropoffLat,
        body.dropoffLng,
        distanceKm,
        estimatedPrice,
        body.loaderNeeded ? 1 : 0,
        body.floorCarry || 0,
        deliveryOtp,
      );

    const full = this.getCargoDetails(id);
    this.gateway.emitCargoNew(full);
    return full;
  }

  getAvailableCargo(userId?: string) {
    if (userId) {
      const driver = this.database.db
        .prepare(`SELECT id, service_type, verification_status FROM drivers WHERE user_id = ?`)
        .get(userId) as { id: string; service_type: string; verification_status: string } | undefined;
      if (!driver || driver.verification_status !== 'approved' || driver.service_type !== 'cargo') {
        return [];
      }
      if (this.finance && !this.finance.canDriverAcceptOrders(driver.id).allowed) {
        return [];
      }
    }
    return this.database.db
      .prepare(
        `SELECT co.*, cv.name as vehicle_name
         FROM cargo_orders co
         JOIN cargo_vehicles cv ON cv.id = co.vehicle_type_id
         WHERE co.status = 'searching' AND co.driver_id IS NULL
         ORDER BY co.created_at DESC`,
      )
      .all();
  }

  getMyCargo(userId: string, role: 'customer' | 'driver') {
    if (role === 'driver') {
      const driver = this.database.db
        .prepare(`SELECT id FROM drivers WHERE user_id = ?`)
        .get(userId) as { id: string } | undefined;
      if (!driver) return [];
      return this.database.db
        .prepare(
          `SELECT co.*, cv.name as vehicle_name
           FROM cargo_orders co JOIN cargo_vehicles cv ON cv.id = co.vehicle_type_id
           WHERE co.driver_id = ? ORDER BY co.created_at DESC LIMIT 20`,
        )
        .all(driver.id);
    }
    const customer = this.database.db
      .prepare(`SELECT id FROM customers WHERE user_id = ?`)
      .get(userId) as { id: string } | undefined;
    if (!customer) return [];
    return this.database.db
      .prepare(
        `SELECT co.*, cv.name as vehicle_name
         FROM cargo_orders co JOIN cargo_vehicles cv ON cv.id = co.vehicle_type_id
         WHERE co.customer_id = ? ORDER BY co.created_at DESC LIMIT 20`,
      )
      .all(customer.id);
  }

  acceptCargo(cargoId: string, userId: string) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE user_id = ?`)
      .get(userId) as any;
    if (!driver || driver.verification_status !== 'approved') {
      throw new ForbiddenException('Tasdiqlangan haydovchi profili kerak');
    }
    if (driver.service_type !== 'cargo') {
      throw new ForbiddenException("Yo'lovchi haydovchisi yuk buyurtmasini ola olmaydi");
    }
    if (this.finance && !this.finance.canDriverAcceptOrders(driver.id).allowed) {
      throw new ForbiddenException(INSUFFICIENT_BALANCE_MSG);
    }
    const cargoRow = this.database.db
      .prepare(`SELECT estimated_price FROM cargo_orders WHERE id = ?`)
      .get(cargoId) as { estimated_price: number } | undefined;
    const res = this.database.db
      .prepare(
        `UPDATE cargo_orders SET driver_id = ?, status = 'accepted', updated_at = datetime('now')
         WHERE id = ? AND status = 'searching' AND driver_id IS NULL`,
      )
      .run(driver.id, cargoId);
    if (res.changes === 0) {
      throw new ConflictException('Yuk buyurtmasi allaqachon olingan');
    }
    if (this.finance && cargoRow) {
      this.finance.reserveForOrder(driver.id, cargoId, cargoRow.estimated_price);
    }
    const full = this.getCargoDetails(cargoId);
    this.gateway.emitCargoClosed(cargoId, driver.id);
    this.gateway.emitCargoUpdated(full);
    return full;
  }

  updateCargoStatus(
    cargoId: string,
    userId: string,
    status: string,
    otp?: string,
  ) {
    const cargo = this.database.db
      .prepare(
        `SELECT co.*, d.user_id as driver_user_id, c.user_id as customer_user_id
         FROM cargo_orders co
         JOIN customers c ON c.id = co.customer_id
         LEFT JOIN drivers d ON d.id = co.driver_id
         WHERE co.id = ?`,
      )
      .get(cargoId) as any;
    if (!cargo) throw new NotFoundException('Yuk buyurtmasi topilmadi');

    if (cargo.driver_user_id !== userId && cargo.customer_user_id !== userId) {
      throw new ForbiddenException('Sizda ushbu yuk buyurtmasini o‘zgartirish huquqi yo‘q');
    }
    if (cargo.customer_user_id === userId && status !== 'cancelled') {
      throw new ForbiddenException('Mijoz yuk buyurtmasini faqat bekor qilishi mumkin');
    }
    if (cargo.status === 'delivered' || cargo.status === 'cancelled') {
      throw new BadRequestException('Yakunlangan yuk buyurtmasini o‘zgartirib bo‘lmaydi');
    }

    if (status === 'delivered' && cargo.delivery_otp && otp && otp !== cargo.delivery_otp) {
      throw new BadRequestException("Qabul qiluvchi OTP kodi noto'g'ri");
    }

    this.database.db
      .prepare(
        `UPDATE cargo_orders SET status = ?, updated_at = datetime('now') WHERE id = ?`,
      )
      .run(status, cargoId);

    if (status === 'delivered' && cargo.driver_id) {
      this.database.db
        .prepare(
          `UPDATE drivers SET total_trips = total_trips + 1, daily_earnings = daily_earnings + ?, total_earnings = total_earnings + ? WHERE id = ?`,
        )
        .run(cargo.estimated_price, cargo.estimated_price, cargo.driver_id);
      this.finance?.settleOrderCommission(cargoId, cargo.driver_id, cargo.estimated_price);
    } else if (status === 'cancelled') {
      this.finance?.releaseReservation(cargoId);
    }

    const full = this.getCargoDetails(cargoId);
    this.gateway.emitCargoUpdated(full);
    return full;
  }
}
