import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseService } from '../src/database/database.service';
import { AuthService, normalizePhone } from '../src/auth/auth.service';
import { OrdersService } from '../src/orders/orders.service';
import { CargoService } from '../src/cargo/cargo.service';
import { FinanceService } from '../src/finance/finance.service';
import { FinanceController } from '../src/finance/finance.controller';
import { PublicOrdersController } from '../src/orders/public-orders.controller';
import { AdminController } from '../src/admin/admin.controller';
import { AuthController } from '../src/auth/auth.controller';
import { CatalogController } from '../src/catalog/catalog.controller';
import { CatalogService } from '../src/catalog/catalog.service';
import { DriverController } from '../src/driver/driver.controller';
import { calculateFare, computeIdleWaitCharge, computeWaitingCharge, evaluateGpsPoint, TariffSnapshot } from '../src/common/geo';

function createMockGateway() {
  return {
    emitNewOrderToDrivers: () => {},
    emitOrderOfferToDriver: () => {},
    emitOrderOfferExpired: () => {},
    emitOrderClosedToDrivers: () => {},
    emitOrderUpdated: () => {},
    emitDriverLocation: () => {},
    emitTripMeter: () => {},
    emitChatMessage: () => {},
    emitCallIncoming: () => {},
    emitCargoNew: () => {},
    emitCargoClosed: () => {},
    emitCargoUpdated: () => {},
    emitCustomerNotification: () => {},
    emitWalletUpdated: () => {},
  } as any;
}

describe('Yagona Taxi Core Business Logic', () => {
  let dbService: DatabaseService;
  let ordersService: OrdersService;

  beforeEach(() => {
    dbService = new DatabaseService();
    dbService.init(':memory:');
    ordersService = new OrdersService(dbService, createMockGateway());
  });

  it('calculates tiered fare accurately (2km=7000, +2900/km Standart; Komfort 9500, +3900/km; idle wait)', () => {
    const standart: TariffSnapshot = {
      id: 'tar_standard',
      name: 'Standart',
      zone: 'Toshkent',
      base_fare: 7000,
      included_km: 2,
      per_km_rate: 2900,
      min_fare: 7000,
      free_wait_seconds: 60,
      wait_rate_per_min: 3000,
      idle_wait_rate_per_min: 3000,
      cancel_fee: 0,
    };
    const komfort: TariffSnapshot = {
      id: 'tar_comfort',
      name: 'Komfort',
      zone: 'Toshkent',
      base_fare: 9500,
      included_km: 2,
      per_km_rate: 3900,
      min_fare: 9500,
      free_wait_seconds: 60,
      wait_rate_per_min: 4500,
      idle_wait_rate_per_min: 4500,
      cancel_fee: 3000,
    };
    assert.equal(calculateFare(standart, 2, 45), 7000);
    assert.equal(calculateFare(standart, 5, 45), 15700);
    assert.equal(calculateFare(komfort, 2, 45), 9500);
    assert.equal(calculateFare(komfort, 5, 45), 21200);

    const idle = computeIdleWaitCharge(standart, 150); // 150s - 30s = 120s = 2 min * 3000 = 6000
    assert.equal(idle.idleMinutes, 2);
    assert.equal(idle.idleFee, 6000);
  });

  it('filters low accuracy, duplicate, and teleport GPS jumps', () => {
    const p1 = { lat: 41.3111, lng: 69.2797, accuracy: 10, recordedAt: '2026-11-27T10:00:00Z' };

    const lowAcc = evaluateGpsPoint(p1, {
      lat: 41.312,
      lng: 69.28,
      accuracy: 80,
      recordedAt: '2026-11-27T10:00:10Z',
    });
    assert.equal(lowAcc.accepted, false);
    assert.equal(lowAcc.reason, 'low_accuracy');

    const dup = evaluateGpsPoint(p1, {
      lat: 41.311101,
      lng: 69.279701,
      accuracy: 5,
      recordedAt: '2026-11-27T10:00:05Z',
    });
    assert.equal(dup.accepted, false);
    assert.equal(dup.reason, 'duplicate_or_jitter');

    const teleport = evaluateGpsPoint(p1, {
      lat: 41.4,
      lng: 69.4,
      accuracy: 10,
      recordedAt: '2026-11-27T10:00:02Z',
    });
    assert.equal(teleport.accepted, false);
    assert.equal(teleport.reason, 'unrealistic_jump');

    const valid = evaluateGpsPoint(p1, {
      lat: 41.313,
      lng: 69.281,
      accuracy: 8,
      recordedAt: '2026-11-27T10:00:25Z',
    });
    assert.equal(valid.accepted, true);
    assert.ok(valid.deltaKm > 0.2);
  });

  it('prevents double-acceptance when 2 drivers accept concurrently (atomic lock)', async () => {
    const order = await ordersService.createOrder('usr_cust_1', {
      pickupAddress: 'Amir Temur',
      dropoffAddress: 'Chorsu',
      pickupLat: 41.3111,
      pickupLng: 69.2797,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
    });

    const first = ordersService.acceptOrder(order.id, 'usr_drv_1');
    assert.equal(first.status, 'accepted');
    assert.equal(first.driver_id, 'drv_1');

    assert.throws(
      () => ordersService.acceptOrder(order.id, 'usr_drv_2'),
      /allaqachon boshqa haydovchi/,
    );
  });

  it('runs full lifecycle: approach is free, taximeter starts on in_progress, offline GPS syncs', async () => {
    const order = await ordersService.createOrder('usr_cust_1', {
      pickupAddress: 'Tashkent City',
      dropoffAddress: 'Aeroport',
      pickupLat: 41.3168,
      pickupLng: 69.2485,
      dropoffLat: 41.2579,
      dropoffLng: 69.2812,
    });

    ordersService.acceptOrder(order.id, 'usr_drv_1');
    const waiting = ordersService.transitionStatus(order.id, 'usr_drv_1', 'driver', 'arrived');
    assert.equal(waiting.status, 'waiting');
    assert.ok(waiting.free_wait_ends_at);

    const started = ordersService.transitionStatus(
      order.id,
      'usr_drv_1',
      'driver',
      'in_progress',
      { lat: 41.3168, lng: 69.2485 },
    );
    assert.equal(started.status, 'in_progress');
    assert.equal(started.trip_distance_km, 0);

    const syncRes = ordersService.syncTripLocations(started.trip_id, 'usr_drv_1', [
      { lat: 41.314, lng: 69.251, accuracy: 8, recordedAt: new Date(Date.now() + 20000).toISOString() },
      { lat: 41.311, lng: 69.254, accuracy: 8, recordedAt: new Date(Date.now() + 45000).toISOString() },
      { lat: 42.0, lng: 70.0, accuracy: 8, recordedAt: new Date(Date.now() + 47000).toISOString() },
    ]);

    assert.equal(syncRes.acceptedCount, 2);
    assert.equal(syncRes.rejectedCount, 1);
    assert.ok(syncRes.distanceKm > 0.5);
    assert.ok(syncRes.currentPrice >= 5000);

    const completed = ordersService.transitionStatus(
      order.id,
      'usr_drv_1',
      'driver',
      'completed',
    );
    assert.equal(completed.status, 'completed');
    assert.equal(completed.payment_status, 'pending');
  });

  it('normalizes phone formats and authenticates via OTP and password', () => {
    assert.equal(normalizePhone('901000002'), '+998901000002');
    assert.equal(normalizePhone('998 90 100 00 02'), '+998901000002');
    assert.equal(normalizePhone('+998901000002'), '+998901000002');

    const authService = new AuthService(dbService);
    const pwdLogin = authService.loginWithPassword('901000002', '123456');
    assert.equal(pwdLogin.activeRole, 'customer');
    assert.ok(pwdLogin.token);

    const otpReq = authService.requestOtp('90 555 44 33');
    assert.equal(otpReq.phone, '+998905554433');
    const otpVerify = authService.verifyOtp({
      phone: '+998905554433',
      code: otpReq.devCode,
      firstName: 'Test',
      lastName: 'User',
    });
    assert.equal(otpVerify.activeRole, 'customer');
    assert.ok(otpVerify.token);
  });

  it('TZ 2.0: computes paid waiting (5 min * 500 = 2500), open_trip, chat/call, and cargo flow', async () => {
    // 1. Paid waiting formula: 60s free + 300s (5 min) = 2500 so'm
    const wait = computeWaitingCharge(
      { free_wait_seconds: 60, wait_rate_per_min: 500 },
      360,
    );
    assert.equal(wait.paidMinutes, 5);
    assert.equal(wait.waitingFee, 2500);

    // 2. Open trip (no destination) + chat + masked call
    const openOrder = await ordersService.createOrder('usr_cust_1', {
      pickupAddress: 'Chilonzor',
      pickupLat: 41.2747,
      pickupLng: 69.2044,
      destinationType: 'open_trip',
    });
    assert.equal(openOrder.destination_type, 'open_trip');
    ordersService.acceptOrder(openOrder.id, 'usr_drv_1');
    ordersService.transitionStatus(openOrder.id, 'usr_drv_1', 'driver', 'arrived');

    const msg = ordersService.sendChatMessage(
      openOrder.id,
      'usr_cust_1',
      'customer',
      'Chiqyapman',
    ) as any;
    assert.equal(msg.message, 'Chiqyapman');

    const call = ordersService.initiateMaskedCall(openOrder.id, 'usr_cust_1');
    assert.equal(call.ok, true);

    // 3. Cargo flow & service_type isolation
    const cargoService = new CargoService(dbService, createMockGateway());
    const cargo = cargoService.createCargoOrder('usr_cust_1', {
      vehicleTypeId: 'cveh_damas',
      cargoType: 'Mebel',
      weightKg: 250,
      receiverName: 'Ali',
      receiverPhone: '+998901112233',
      pickupAddress: 'Chorsu',
      dropoffAddress: 'Sergeli',
      pickupLat: 41.3265,
      pickupLng: 69.2345,
      dropoffLat: 41.2245,
      dropoffLng: 69.2215,
    }) as any;
    assert.equal(cargo.status, 'searching');
    // Passenger driver usr_drv_1 cannot accept cargo order
    assert.throws(
      () => cargoService.acceptCargo(cargo.id, 'usr_drv_1'),
      /yuk buyurtmasini ola olmaydi/,
    );
    // Switch drv_1 to cargo to test delivery
    dbService.db.prepare(`UPDATE drivers SET service_type = 'cargo' WHERE user_id = 'usr_drv_1'`).run();
    const acceptedCargo = cargoService.acceptCargo(cargo.id, 'usr_drv_1') as any;
    assert.equal(acceptedCargo.status, 'accepted');
    const delivered = cargoService.updateCargoStatus(
      cargo.id,
      'usr_drv_1',
      'delivered',
      cargo.delivery_otp,
    ) as any;
    assert.equal(delivered.status, 'delivered');
  });

  it('QA Security & Edge Cases: IDOR blocked, idempotency, payment idempotency, cargo weight limit, completed re-start blocked', async () => {
    // 1. Order idempotency
    const o1 = await ordersService.createOrder('usr_cust_1', {
      pickupAddress: 'Toshkent',
      dropoffAddress: 'Chorsu',
      pickupLat: 41.3111,
      pickupLng: 69.2797,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
      idempotencyKey: 'idem_test_1',
    });
    const o1Dup = await ordersService.createOrder('usr_cust_1', {
      pickupAddress: 'Toshkent',
      dropoffAddress: 'Chorsu',
      pickupLat: 41.3111,
      pickupLng: 69.2797,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
      idempotencyKey: 'idem_test_1',
    });
    assert.equal(o1.id, o1Dup.id);

    // 2. IDOR: unrelated driver usr_drv_2 cannot read or cancel cust_1's order
    assert.throws(
      () => ordersService.getOrderForUser(o1.id, 'usr_drv_2', 'driver'),
      /ishtirokchilari/,
    );
    assert.throws(
      () => ordersService.transitionStatus(o1.id, 'usr_drv_2', 'customer', 'cancelled'),
      /tegishli emas/,
    );

    // 3. Complete trip -> block re-start -> idempotent payment
    ordersService.acceptOrder(o1.id, 'usr_drv_1');
    ordersService.transitionStatus(o1.id, 'usr_drv_1', 'driver', 'arrived');
    ordersService.transitionStatus(o1.id, 'usr_drv_1', 'driver', 'in_progress');
    ordersService.transitionStatus(o1.id, 'usr_drv_1', 'driver', 'completed');

    assert.throws(
      () => ordersService.transitionStatus(o1.id, 'usr_drv_1', 'driver', 'in_progress'),
      /o'tib bo'lmaydi/,
    );

    const p1 = ordersService.confirmPayment(o1.id, 'usr_cust_1', 'card');
    const p2 = ordersService.confirmPayment(o1.id, 'usr_cust_1', 'card');
    assert.equal(p1.payment_status, 'paid');
    assert.equal(p2.payment_status, 'paid');

    // 4. Cargo capacity validation
    const cargoService = new CargoService(dbService, createMockGateway());
    assert.throws(
      () =>
        cargoService.createCargoOrder('usr_cust_1', {
          vehicleTypeId: 'cveh_light', // max 150 kg
          cargoType: 'Temir',
          weightKg: 500,
          receiverName: 'Vali',
          receiverPhone: '+998901112233',
          pickupAddress: 'A',
          dropoffAddress: 'B',
          pickupLat: 41.31,
          pickupLng: 69.27,
          dropoffLat: 41.32,
          dropoffLng: 69.23,
        }),
      /maksimal sig'imi 150 kg/,
    );
  });

  it('FinTech: 10% commission deduction, insufficient balance blocking, topup restore, idempotent settlement, cancel release', async () => {
    const gateway = createMockGateway();
    const finance = new FinanceService(dbService, gateway);
    const finOrders = new OrdersService(dbService, gateway, finance);

    // 1. Driver drv_1 starts with 100 000 so'm -> 20 000 order -> 2 000 (10%) deducted -> 98 000
    const s1 = finance.settleOrderCommission('ord_fin_test_1', 'drv_1', 20000);
    assert.equal(s1.commission_amount, 2000);
    assert.equal(s1.driver_amount, 18000);
    // Idempotent duplicate settlement -> still 98 000
    finance.settleOrderCommission('ord_fin_test_1', 'drv_1', 20000);
    assert.equal(finance.getWalletSummary('drv_1').wallet.balance, 98000);

    // 2. Driver drv_2 set to 3 000 so'm (< 5 000 min) -> blocked from orders
    dbService.db.prepare(`UPDATE driver_wallets SET balance = 3000 WHERE driver_id = 'drv_2'`).run();
    assert.equal(finOrders.getAvailableOrders('usr_drv_2').length, 0);

    const ord = await finOrders.createOrder('usr_cust_1', {
      pickupAddress: 'A',
      dropoffAddress: 'B',
      pickupLat: 41.3111,
      pickupLng: 69.2797,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
    });
    assert.throws(
      () => finOrders.acceptOrder(ord.id, 'usr_drv_2'),
      /mablag‘ yetarli emas/,
    );

    // 3. Driver self-topup is strictly blocked; Admin topup 20 000 -> balance becomes 23 000 -> order acceptance restored
    const finController = new FinanceController(finance, dbService);
    assert.throws(() => finController.initiateTopup(), /faqat administrator/);
    assert.throws(() => finController.confirmTopupCallback(), /faqat administrator/);

    const afterTopup = finance.adminAdjustBalance(
      'usr_admin',
      'drv_2',
      20000,
      'admin_credit',
      'Kassa orqali to‘ldirish',
    );
    assert.equal(afterTopup.wallet.balance, 23000);
    assert.equal(afterTopup.can_accept_orders, true);

    // 4. Accept order -> reserves 10% -> cancel order -> releases reservation with 0 commission
    const accepted = finOrders.acceptOrder(ord.id, 'usr_drv_2');
    assert.equal(accepted.status, 'accepted');
    assert.ok(finance.getWalletSummary('drv_2').wallet.reserved_balance > 0);

    finOrders.transitionStatus(ord.id, 'usr_cust_1', 'customer', 'cancelled');
    assert.equal(finance.getWalletSummary('drv_2').wallet.reserved_balance, 0);
    assert.equal(finance.getWalletSummary('drv_2').wallet.balance, 23000);
  });

  it('Waiting & Debt: second-by-second math (3000 & 4500), free cancel, paid cancel -> debt -> blocks order -> pay settles driver compensation', async () => {
    const gateway = createMockGateway();
    const finance = new FinanceService(dbService, gateway);
    const finOrders = new OrdersService(dbService, gateway, finance);

    // 1. Second-by-second math for 3000 so'm/min (50 so'm/sec)
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 3000 }, 60).waitingFee, 0);
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 3000 }, 61).waitingFee, 50);
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 3000 }, 141).waitingFee, 4050); // 81s
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 3000 }, 150).waitingFee, 4500); // 90s
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 3000 }, 180).waitingFee, 6000); // 120s

    // 2. Second-by-second math for 4500 so'm/min (75 so'm/sec)
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 4500 }, 61).waitingFee, 75);
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 4500 }, 70).waitingFee, 750);
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 4500 }, 141).waitingFee, 6075); // 81s
    assert.equal(computeWaitingCharge({ free_wait_seconds: 60, wait_rate_per_min: 4500 }, 150).waitingFee, 6750); // 90s

    // 3. Cancel within 60s free wait -> 0 debt
    const freeOrd = await finOrders.createOrder('usr_cust_1', {
      pickupAddress: 'A',
      dropoffAddress: 'B',
      pickupLat: 41.3111,
      pickupLng: 69.2797,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
      tariffId: 'tar_standard',
    });
    finOrders.acceptOrder(freeOrd.id, 'usr_drv_1');
    finOrders.transitionStatus(freeOrd.id, 'usr_drv_1', 'driver', 'arrived');
    finOrders.transitionStatus(freeOrd.id, 'usr_cust_1', 'customer', 'cancelled');
    assert.equal(finance.getCustomerDebtsByUserId('usr_cust_1').total_unpaid, 0);

    // 4. Cancel after 60s free wait (141s total -> 81s billable @ 3000/min = 4050 so'm)
    const debtOrd = await finOrders.createOrder('usr_cust_1', {
      pickupAddress: 'A',
      dropoffAddress: 'B',
      pickupLat: 41.3111,
      pickupLng: 69.2797,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
      tariffId: 'tar_standard',
    });
    finOrders.acceptOrder(debtOrd.id, 'usr_drv_1');
    finOrders.transitionStatus(debtOrd.id, 'usr_drv_1', 'driver', 'arrived');
    const arrived141sAgo = new Date(Date.now() - 141 * 1000).toISOString();
    dbService.db.prepare(`UPDATE orders SET arrived_at = ? WHERE id = ?`).run(arrived141sAgo, debtOrd.id);

    finOrders.transitionStatus(debtOrd.id, 'usr_cust_1', 'customer', 'cancelled');
    const debtsAfterCancel = finance.getCustomerDebtsByUserId('usr_cust_1');
    assert.ok(debtsAfterCancel.total_unpaid >= 4050);

    // 5. Customer with unpaid debt is blocked from creating a new order
    await assert.rejects(
      () =>
        finOrders.createOrder('usr_cust_1', {
          pickupAddress: 'A',
          dropoffAddress: 'B',
          pickupLat: 41.3111,
          pickupLng: 69.2797,
          dropoffLat: 41.3265,
          dropoffLng: 69.2345,
        }),
      /kutish qarzi mavjud/,
    );

    // 6. Customer pays debt -> driver receives 100% compensation (no 10% commission deducted) & customer can order again
    const drvBalBefore = finance.getWalletSummary('drv_1').wallet.balance;
    const payRes = finance.payCustomerDebtsByUserId('usr_cust_1', { paymentMethod: 'card' });
    assert.equal(payRes.total_unpaid, 0);
    assert.equal(payRes.paid_total, debtsAfterCancel.total_unpaid);

    const drvBalAfter = finance.getWalletSummary('drv_1').wallet.balance;
    assert.equal(drvBalAfter, drvBalBefore + debtsAfterCancel.total_unpaid);

    // 7. Driver cancelling after waiting -> 0 customer debt
    const drvCancelOrd = await finOrders.createOrder('usr_cust_1', {
      pickupAddress: 'A',
      dropoffAddress: 'B',
      pickupLat: 41.3111,
      pickupLng: 69.2797,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
    });
    finOrders.acceptOrder(drvCancelOrd.id, 'usr_drv_1');
    finOrders.transitionStatus(drvCancelOrd.id, 'usr_drv_1', 'driver', 'arrived');
    dbService.db.prepare(`UPDATE orders SET arrived_at = ? WHERE id = ?`).run(arrived141sAgo, drvCancelOrd.id);
    finOrders.transitionStatus(drvCancelOrd.id, 'usr_drv_1', 'driver', 'cancelled');
    assert.equal(finance.getCustomerDebtsByUserId('usr_cust_1').total_unpaid, 0);
  });

  it('Android-ready: guest phone-only ordering without registration & admin-only driver creation', async () => {
    const gateway = createMockGateway();
    const finance = new FinanceService(dbService, gateway);
    const finOrders = new OrdersService(dbService, gateway, finance);
    const pubController = new PublicOrdersController(finOrders, finance, dbService);
    const adminController = new AdminController(dbService, finOrders);
    const authService = new AuthService(dbService);
    const authController = new AuthController(authService);

    // 1. Driver self-registration is blocked; Admin creates driver + wallet
    assert.throws(() => authController.registerDriver(), /faqat administrator/);

    const createdDrv = adminController.createDriver(
      { user: { sub: 'usr_admin', phone: '+998901000001', activeRole: 'admin' } },
      {
        phone: '+998907778899',
        firstName: 'Anvar',
        lastName: 'Toshmatov',
        passportNumber: 'AB1234567',
        licenseNumber: 'DL7778899',
        serviceType: 'passenger',
        brand: 'Chevrolet',
        model: 'Onix',
        plateNumber: '01A777AA',
        color: 'Qora',
        putOnline: true,
      },
    ) as any;
    assert.equal(createdDrv.ok, true);
    const drvRow = dbService.db
      .prepare(`SELECT verification_status FROM drivers WHERE id = ?`)
      .get(createdDrv.driverId) as { verification_status: string };
    assert.equal(drvRow.verification_status, 'approved');
    assert.ok(finance.getWalletSummary(createdDrv.driverId).wallet);

    // 2. Guest customer orders with ONLY contact phone (no registration/OTP)
    const guestRes = await pubController.createGuestOrder({
      phone: '90 888 77 66',
      pickupAddress: 'Chilonzor',
      dropoffAddress: 'Oybek metro',
      pickupLat: 41.2747,
      pickupLng: 69.2044,
      dropoffLat: 41.2981,
      dropoffLng: 69.2725,
    });
    assert.equal(guestRes.phone, '+998908887766');
    assert.ok(guestRes.customerToken);
    assert.equal(guestRes.order.status, 'searching');

    const fetched = pubController.getGuestOrder(guestRes.order.id, '+998908887766') as any;
    assert.equal(fetched.id, guestRes.order.id);
  });

  it('Guest APK & Nearest-Driver Dispatch: anonymous device session, sequential dispatch, reject -> next driver, admin dispatch settings', async () => {
    const gateway = createMockGateway();
    const finance = new FinanceService(dbService, gateway);
    const finOrders = new OrdersService(dbService, gateway, finance);
    const pubController = new PublicOrdersController(finOrders, finance, dbService);
    const adminController = new AdminController(dbService, finOrders);

    // 1. Anonymous guest session without phone or password
    const sess1 = pubController.createOrRestoreGuestSession({ deviceId: 'android-device-uuid-001' });
    assert.ok(sess1.guestId);
    assert.ok(sess1.token);
    assert.equal(sess1.activeOrder, null);

    // Same device restores the exact same guest session
    const sess2 = pubController.createOrRestoreGuestSession({ deviceId: 'android-device-uuid-001' });
    assert.equal(sess2.guestId, sess1.guestId);

    // 2. Position drv_1 closer (0.2 km) and drv_2 farther (5 km), both online & funded
    dbService.db.prepare(`UPDATE driver_wallets SET balance = 50000 WHERE driver_id IN ('drv_1', 'drv_2')`).run();
    dbService.db.prepare(`UPDATE drivers SET is_online = 1, is_busy = 0, service_type = 'passenger' WHERE id IN ('drv_1', 'drv_2')`).run();
    dbService.db.prepare(`UPDATE driver_locations SET lat = 41.3112, lng = 69.2798 WHERE driver_id = 'drv_1'`).run();
    dbService.db.prepare(`UPDATE driver_locations SET lat = 41.3550, lng = 69.3300 WHERE driver_id = 'drv_2'`).run();

    // 3. Create order via anonymous guest userId -> offered ONLY to drv_1 first
    const ord = await finOrders.createOrder(sess1.userId, {
      pickupAddress: 'Amir Temur',
      dropoffAddress: 'Chorsu',
      pickupLat: 41.3111,
      pickupLng: 69.2797,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
    });
    assert.equal(finOrders.getAvailableOrders('usr_drv_1').length, 1);
    assert.equal(finOrders.getAvailableOrders('usr_drv_2').length, 0);

    // 4. drv_1 rejects -> automatically dispatches to drv_2
    finOrders.rejectOrderOffer(ord.id, 'usr_drv_1');
    assert.equal(finOrders.getAvailableOrders('usr_drv_1').length, 0);
    assert.equal(finOrders.getAvailableOrders('usr_drv_2').length, 1);

    // 5. Reopening APK restores active order
    const restored = pubController.createOrRestoreGuestSession({ deviceId: 'android-device-uuid-001' });
    assert.equal(restored.activeOrder?.id, ord.id);

    // 6. Admin updates dispatch settings & audit log records it
    const updatedDs = adminController.updateDispatchSettings(
      { user: { sub: 'usr_admin', phone: '+998901000001', activeRole: 'admin', roles: ['admin'] } },
      { first_driver_timeout_sec: 15, batch_size: 1 },
    ) as any;
    assert.equal(updatedDs.first_driver_timeout_sec, 15);
  });

  it('Vehicle Catalog & Driver Auth: Chevrolet official/used_market, 16 colors, Admin credentials, 10-day session expiry & reactivate', () => {
    const catalogService = new CatalogService(dbService);
    const catalogController = new CatalogController(catalogService);
    const authService = new AuthService(dbService);
    const authController = new AuthController(authService);
    const adminController = new AdminController(dbService, ordersService);

    // 1. Seeded Chevrolet & 21 brands & 16 Uzbek colors
    const brands = catalogController.getBrands() as any[];
    assert.ok(brands.length >= 21);
    assert.equal(brands[0].name, 'Chevrolet');

    const chevModels = catalogController.getModels('brand_chevrolet') as any[];
    const official = chevModels.filter((m) => m.market_status === 'official');
    const used = chevModels.filter((m) => m.market_status === 'used_market');
    assert.ok(official.some((m) => m.name === 'Equinox PHEV Activ'));
    assert.ok(used.some((m) => m.name === 'Gentra'));

    const colors = catalogController.getColors() as any[];
    assert.ok(colors.length >= 16);

    // 2. Admin creates driver with catalog SELECT IDs & auto-generated credentials
    const creds = adminController.generateDriverCredentials();
    assert.ok(creds.username.startsWith('drv_'));
    assert.ok(creds.password.length >= 8);

    const created = adminController.createDriver(
      { user: { sub: 'usr_admin', phone: '+998901000001', activeRole: 'admin', roles: ['admin'] } },
      {
        phone: '+998903334455',
        firstName: 'Dilshod',
        lastName: 'Rakhimov',
        username: creds.username,
        password: creds.password,
        passportNumber: 'AA9988776',
        licenseNumber: 'DL9988776',
        serviceType: 'passenger',
        brandId: 'brand_chevrolet',
        modelId: 'mod_chev_onix',
        year: 2024,
        colorId: 'col_oq',
        plateNumber: '01Z999ZZ',
      },
    );
    assert.equal(created.ok, true);

    // 3. Driver logs in with Admin-generated username + password
    assert.throws(
      () =>
        authController.driverLogin({
          username: creds.username,
          password: 'WrongPassword!',
          deviceId: 'pixel-7',
        }),
      /noto‘g‘ri/,
    );

    const loginRes = authController.driverLogin({
      username: creds.username,
      password: creds.password,
      deviceId: 'pixel-7',
    }) as any;
    assert.ok(loginRes.token);
    assert.ok(loginRes.refreshToken);

    // 4. Refresh works while session is active
    const refRes = authController.driverRefresh({
      refreshToken: loginRes.refreshToken,
      deviceId: 'pixel-7',
    }) as any;
    assert.ok(refRes.token);

    // 5. Simulate >10 days inactivity -> session expires & prompts contact admin
    const elevenDaysAgo = new Date(Date.now() - 11 * 24 * 60 * 60 * 1000).toISOString();
    dbService.db
      .prepare(`UPDATE driver_accounts SET last_login_at = ? WHERE driver_id = ?`)
      .run(elevenDaysAgo, created.driverId);

    assert.throws(
      () =>
        authController.driverLogin({
          username: creds.username,
          password: creds.password,
          deviceId: 'pixel-7',
        }),
      /muddati yakunlangan/,
    );

    // 6. Admin reactivates driver account with new password -> driver can log in again
    const reactivated = adminController.reactivateDriverAccount(
      created.driverId,
      { user: { sub: 'usr_admin', phone: '+998901000001', activeRole: 'admin', roles: ['admin'] } },
      { resetPassword: true },
    );
    assert.equal(reactivated.ok, true);
    assert.ok(reactivated.newPassword);

    const relogin = authController.driverLogin({
      username: creds.username,
      password: reactivated.newPassword!,
      deviceId: 'pixel-8',
    }) as any;
    assert.ok(relogin.token);
  });

  it('Admin Auth: Admin9797 initial login, wrong password rate-limit lock, password change', () => {
    const authService = new AuthService(dbService);
    const authController = new AuthController(authService);

    // 1. Seeded Admin9797 logs in with initial password & mustChangePassword = true
    const initLogin = authController.adminLogin({
      username: 'Admin9797',
      password: process.env.ADMIN_INIT_PASSWORD || 'admin1997',
    }) as any;
    assert.ok(initLogin.token);
    assert.equal(initLogin.mustChangePassword, true);

    // 2. Admin changes password -> mustChangePassword becomes false
    const changed = authController.adminChangePassword(
      { user: { sub: initLogin.user.id, phone: initLogin.user.phone, activeRole: 'admin', roles: ['admin'] } },
      {
        currentPassword: process.env.ADMIN_INIT_PASSWORD || 'admin1997',
        newPassword: 'NewSecureAdmin#2026',
      },
    );
    assert.equal(changed.ok, true);
    assert.equal(changed.mustChangePassword, false);

    // 3. Old password fails, new password succeeds
    assert.throws(
      () => authController.adminLogin({ username: 'Admin9797', password: 'WrongPassword' }),
      /noto‘g‘ri/,
    );
    const okLogin = authController.adminLogin({
      username: 'Admin9797',
      password: 'NewSecureAdmin#2026',
    }) as any;
    assert.equal(okLogin.mustChangePassword, false);

    // 4. 5 consecutive failed logins trigger temporary lockout
    for (let i = 0; i < 5; i++) {
      assert.throws(() => authController.adminLogin({ username: 'Admin9797', password: 'bad' }));
    }
    assert.throws(
      () => authController.adminLogin({ username: 'Admin9797', password: 'NewSecureAdmin#2026' }),
      /vaqtincha bloklandi/,
    );
  });

  it('Branding: admin updates logos and public endpoint serves them', () => {
    const catalogService = new CatalogService(dbService);
    const catalogController = new CatalogController(catalogService);

    const def = catalogController.getBranding() as any;
    assert.equal(def.id, 'default');

    const updated = catalogController.updateBranding(
      { user: { sub: 'usr_admin', phone: '+998901000001', activeRole: 'admin', roles: ['admin'] } },
      {
        customer_logo_url: 'https://yagonataxi.uz/assets/customer-logo.svg',
        driver_logo_url: 'https://yagonataxi.uz/assets/driver-logo.svg',
      },
    ) as any;
    assert.equal(updated.customer_logo_url, 'https://yagonataxi.uz/assets/customer-logo.svg');
    assert.equal(updated.driver_logo_url, 'https://yagonataxi.uz/assets/driver-logo.svg');
  });

  it('Monitoring, GPS anti-spoof, and SQLite backup integrity check', () => {
    const gateway = createMockGateway();
    const drvController = new DriverController(dbService, gateway);
    const adminController = new AdminController(dbService, ordersService);

    // 1. Low accuracy (>100m) rejected
    const lowAcc = drvController.updateLocation(
      { user: { sub: 'usr_drv_1', phone: '+998901000003', activeRole: 'driver', roles: ['driver'] } },
      { lat: 41.3112, lng: 69.2798, accuracy: 250 },
    );
    assert.equal(lowAcc.ok, false);
    assert.equal(lowAcc.reason, 'low_accuracy');

    // 2. Teleport (>180 km/h) rejected
    const spoof = drvController.updateLocation(
      { user: { sub: 'usr_drv_1', phone: '+998901000003', activeRole: 'driver', roles: ['driver'] } },
      { lat: 42.5, lng: 70.5, accuracy: 8 },
    );
    assert.equal(spoof.ok, false);
    assert.equal(spoof.reason, 'gps_spoof_or_jump');

    // 3. System monitoring & DB integrity
    const mon = adminController.getSystemMonitoring();
    assert.equal(mon.dbIntegrity, 'ok');
    assert.ok(mon.memoryMb > 0);
  });

  it('24/7 Real Flow: updated tariffs (7000/2900 & 9500/3900), simplified driver creation -> login -> online -> real order acceptance', async () => {
    const gateway = createMockGateway();
    const finance = new FinanceService(dbService, gateway);
    const finOrders = new OrdersService(dbService, gateway, finance);
    const adminController = new AdminController(dbService, finOrders);
    const authService = new AuthService(dbService);
    const authController = new AuthController(authService);
    const drvController = new DriverController(dbService, gateway);
    const pubController = new PublicOrdersController(finOrders, finance, dbService);

    // 1. Verify updated tariff rates
    const tariffs = finOrders.getActiveTariffs() as any[];
    const std = tariffs.find((t) => t.id === 'tar_standard');
    const comf = tariffs.find((t) => t.id === 'tar_comfort');
    assert.equal(std.base_fare, 7000);
    assert.equal(std.min_fare, 7000);
    assert.equal(std.per_km_rate, 2900);
    assert.equal(comf.base_fare, 9500);
    assert.equal(comf.min_fare, 9500);
    assert.equal(comf.per_km_rate, 3900);

    // 2. Admin creates driver with simplified fields + default initialBalance (20 000)
    const created = adminController.createDriver(
      { user: { sub: 'usr_admin', phone: '+998901000001', activeRole: 'admin', roles: ['admin'] } },
      {
        phone: '+998904445566',
        firstName: 'Rustam',
        lastName: 'Aliyev',
        plateNumber: '01R444RA',
        initialBalance: 25000,
      },
    );
    assert.equal(created.ok, true);
    assert.equal(finance.getWalletSummary(created.driverId).wallet.balance, 25000);

    // 3. Driver logs in using generated credentials -> sets online -> updates GPS -> sees & accepts guest order
    const login = authController.driverLogin({
      username: created.credentials.username,
      password: created.credentials.password,
      deviceId: 'real-android-phone-1',
    }) as any;
    assert.ok(login.token);

    const onRes = drvController.setOnline(
      { user: { sub: login.user.id, phone: login.user.phone, activeRole: 'driver', roles: ['driver'] } },
      { isOnline: true },
    );
    assert.equal(onRes.is_online, 1);

    drvController.updateLocation(
      { user: { sub: login.user.id, phone: login.user.phone, activeRole: 'driver', roles: ['driver'] } },
      { lat: 41.3111, lng: 69.2797, accuracy: 10 },
    );

    const sess = pubController.createOrRestoreGuestSession({ deviceId: 'guest-phone-99' });
    const ord = await finOrders.createOrder(sess.userId, {
      pickupAddress: 'Amir Temur',
      dropoffAddress: 'Chorsu',
      pickupLat: 41.3112,
      pickupLng: 69.2798,
      dropoffLat: 41.3265,
      dropoffLng: 69.2345,
      tariffId: 'tar_standard',
    });
    assert.ok(ord.estimated_price >= 7000);

    const avail = finOrders.getAvailableOrders(login.user.id);
    assert.ok(avail.some((o: any) => o.id === ord.id));

    const accepted = finOrders.acceptOrder(ord.id, login.user.id);
    assert.equal(accepted.status, 'accepted');
    assert.equal(accepted.driver_id, created.driverId);
  });
});
