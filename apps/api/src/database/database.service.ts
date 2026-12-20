import { Injectable, OnModuleInit } from '@nestjs/common';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, original] = stored.split(':');
  if (!salt || !original) return false;
  const hash = scryptSync(password, salt, 64).toString('hex');
  return hash === original;
}

export function uid(prefix = ''): string {
  const raw = randomBytes(6).toString('hex');
  return prefix ? `${prefix}_${raw}` : raw;
}

@Injectable()
export class DatabaseService implements OnModuleInit {
  public db!: DatabaseSync;

  onModuleInit() {
    this.init();
  }

  public init(dbPath?: string) {
    if (this.db) return;
    const resolvedPath =
      dbPath ||
      process.env.DB_PATH ||
      path.resolve(process.cwd(), 'data', 'yagona_taxi.sqlite');

    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }

    this.db = new DatabaseSync(resolvedPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.createSchema();
    this.migrateExistingTables();
    this.seedInitialData();
    this.seedVehicleCatalogAndApk();
  }

  private migrateExistingTables() {
    const orderCols = this.db.prepare(`PRAGMA table_info(orders)`).all() as Array<{ name: string }>;
    const orderNames = new Set(orderCols.map((c) => c.name));
    if (!orderNames.has('destination_type')) {
      this.db.exec(`ALTER TABLE orders ADD COLUMN destination_type TEXT NOT NULL DEFAULT 'standard'`);
    }
    if (!orderNames.has('selected_route_geometry')) {
      this.db.exec(`ALTER TABLE orders ADD COLUMN selected_route_geometry TEXT`);
    }

    const driverCols = this.db.prepare(`PRAGMA table_info(drivers)`).all() as Array<{ name: string }>;
    const driverNames = new Set(driverCols.map((c) => c.name));
    if (!driverNames.has('service_type')) {
      this.db.exec(`ALTER TABLE drivers ADD COLUMN service_type TEXT NOT NULL DEFAULT 'passenger'`);
    }
    if (!driverNames.has('preferred_tariff')) {
      this.db.exec(`ALTER TABLE drivers ADD COLUMN preferred_tariff TEXT NOT NULL DEFAULT 'all'`);
    }
    if (!driverNames.has('allowed_tariffs')) {
      this.db.exec(`ALTER TABLE drivers ADD COLUMN allowed_tariffs TEXT NOT NULL DEFAULT '["tar_standard","tar_comfort"]'`);
    }

    const tariffCols = this.db.prepare(`PRAGMA table_info(tariffs)`).all() as Array<{ name: string }>;
    const tariffNames = new Set(tariffCols.map((c) => c.name));
    if (!tariffNames.has('included_km')) {
      this.db.exec(`ALTER TABLE tariffs ADD COLUMN included_km REAL NOT NULL DEFAULT 2`);
    }
    if (!tariffNames.has('idle_wait_rate_per_min')) {
      this.db.exec(`ALTER TABLE tariffs ADD COLUMN idle_wait_rate_per_min INTEGER NOT NULL DEFAULT 800`);
    }

    const tripCols = this.db.prepare(`PRAGMA table_info(trips)`).all() as Array<{ name: string }>;
    const tripNames = new Set(tripCols.map((c) => c.name));
    if (!tripNames.has('last_moved_at')) {
      this.db.exec(`ALTER TABLE trips ADD COLUMN last_moved_at TEXT`);
    }
    if (!tripNames.has('idle_wait_seconds')) {
      this.db.exec(`ALTER TABLE trips ADD COLUMN idle_wait_seconds INTEGER NOT NULL DEFAULT 0`);
    }
    if (!tripNames.has('idle_wait_charge')) {
      this.db.exec(`ALTER TABLE trips ADD COLUMN idle_wait_charge INTEGER NOT NULL DEFAULT 0`);
    }

    const wsCols = this.db.prepare(`PRAGMA table_info(waiting_sessions)`).all() as Array<{ name: string }>;
    const wsNames = new Set(wsCols.map((c) => c.name));
    if (!wsNames.has('driver_id')) {
      this.db.exec(`ALTER TABLE waiting_sessions ADD COLUMN driver_id TEXT`);
    }
    if (!wsNames.has('customer_id')) {
      this.db.exec(`ALTER TABLE waiting_sessions ADD COLUMN customer_id TEXT`);
    }
    if (!wsNames.has('free_wait_started_at')) {
      this.db.exec(`ALTER TABLE waiting_sessions ADD COLUMN free_wait_started_at TEXT`);
    }
    if (!wsNames.has('paid_wait_started_at')) {
      this.db.exec(`ALTER TABLE waiting_sessions ADD COLUMN paid_wait_started_at TEXT`);
    }
    if (!wsNames.has('billable_wait_seconds')) {
      this.db.exec(`ALTER TABLE waiting_sessions ADD COLUMN billable_wait_seconds INTEGER NOT NULL DEFAULT 0`);
    }
    if (!wsNames.has('status')) {
      this.db.exec(`ALTER TABLE waiting_sessions ADD COLUMN status TEXT NOT NULL DEFAULT 'active'`);
    }

    const orderColsGuest = this.db.prepare(`PRAGMA table_info(orders)`).all() as Array<{ name: string }>;
    if (!orderColsGuest.some((c) => c.name === 'customer_guest_id')) {
      this.db.exec(`ALTER TABLE orders ADD COLUMN customer_guest_id TEXT`);
    }

    // Upgrade default tariff rates if still on old seeded values
    this.db
      .prepare(
        `UPDATE tariffs SET base_fare = 7000, min_fare = 7000, per_km_rate = 2900
         WHERE id = 'tar_standard' AND base_fare = 5000 AND per_km_rate = 1400`,
      )
      .run();
    this.db
      .prepare(
        `UPDATE tariffs SET base_fare = 9500, min_fare = 9500, per_km_rate = 3900
         WHERE id = 'tar_comfort' AND base_fare = 6000 AND per_km_rate = 2400`,
      )
      .run();

    // Ensure Biznes tariff exists in tariffs table
    this.db
      .prepare(
        `INSERT OR IGNORE INTO tariffs (id, name, zone, base_fare, included_km, per_km_rate, min_fare, free_wait_seconds, wait_rate_per_min, idle_wait_rate_per_min, cancel_fee, is_active)
         VALUES ('tar_business', 'Biznes', 'Toshkent', 15000, 2, 5500, 15000, 60, 6000, 6000, 5000, 1)`,
      )
      .run();

    const dlCols = this.db.prepare(`PRAGMA table_info(driver_locations)`).all() as Array<{ name: string }>;
    const dlNames = new Set(dlCols.map((c) => c.name));
    if (!dlNames.has('speed')) {
      this.db.exec(`ALTER TABLE driver_locations ADD COLUMN speed REAL NOT NULL DEFAULT 0`);
    }
    if (!dlNames.has('accuracy')) {
      this.db.exec(`ALTER TABLE driver_locations ADD COLUMN accuracy REAL NOT NULL DEFAULT 10`);
    }
  }

  private createSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        phone TEXT UNIQUE NOT NULL,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        password_hash TEXT,
        avatar_url TEXT,
        language TEXT NOT NULL DEFAULT 'uz',
        is_blocked INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_roles (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        PRIMARY KEY (user_id, role_id)
      );

      CREATE TABLE IF NOT EXISTS otp_codes (
        phone TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        rating REAL NOT NULL DEFAULT 5.0,
        total_orders INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS drivers (
        id TEXT PRIMARY KEY,
        user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        passport_number TEXT NOT NULL,
        license_number TEXT NOT NULL,
        service_type TEXT NOT NULL DEFAULT 'passenger',
        preferred_tariff TEXT NOT NULL DEFAULT 'all',
        allowed_tariffs TEXT NOT NULL DEFAULT '["tar_standard","tar_comfort"]',
        verification_status TEXT NOT NULL DEFAULT 'pending',
        is_online INTEGER NOT NULL DEFAULT 0,
        is_busy INTEGER NOT NULL DEFAULT 0,
        rating REAL NOT NULL DEFAULT 5.0,
        total_trips INTEGER NOT NULL DEFAULT 0,
        daily_earnings INTEGER NOT NULL DEFAULT 0,
        total_earnings INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS vehicles (
        id TEXT PRIMARY KEY,
        driver_id TEXT UNIQUE NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        brand TEXT NOT NULL,
        model TEXT NOT NULL,
        plate_number TEXT NOT NULL,
        color TEXT NOT NULL,
        photo_url TEXT
      );

      CREATE TABLE IF NOT EXISTS driver_documents (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        doc_type TEXT NOT NULL,
        doc_number TEXT NOT NULL,
        file_url TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        reviewed_by TEXT REFERENCES users(id),
        reviewed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS tariffs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        zone TEXT NOT NULL DEFAULT 'Toshkent',
        base_fare INTEGER NOT NULL DEFAULT 5000,
        included_km REAL NOT NULL DEFAULT 2,
        per_km_rate INTEGER NOT NULL DEFAULT 1400,
        min_fare INTEGER NOT NULL DEFAULT 5000,
        free_wait_seconds INTEGER NOT NULL DEFAULT 60,
        wait_rate_per_min INTEGER NOT NULL DEFAULT 500,
        idle_wait_rate_per_min INTEGER NOT NULL DEFAULT 800,
        cancel_fee INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customers(id),
        customer_guest_id TEXT,
        driver_id TEXT REFERENCES drivers(id),
        tariff_id TEXT NOT NULL REFERENCES tariffs(id),
        tariff_snapshot TEXT NOT NULL,
        pickup_address TEXT NOT NULL,
        dropoff_address TEXT NOT NULL,
        pickup_lat REAL NOT NULL,
        pickup_lng REAL NOT NULL,
        dropoff_lat REAL NOT NULL,
        dropoff_lng REAL NOT NULL,
        estimated_distance_km REAL NOT NULL,
        estimated_price INTEGER NOT NULL,
        destination_type TEXT NOT NULL DEFAULT 'standard',
        selected_route_geometry TEXT,
        payment_method TEXT NOT NULL DEFAULT 'cash',
        status TEXT NOT NULL DEFAULT 'searching',
        arrived_at TEXT,
        free_wait_ends_at TEXT,
        cancelled_by TEXT,
        cancel_reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS order_status_history (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        from_status TEXT,
        to_status TEXT NOT NULL,
        changed_by TEXT NOT NULL REFERENCES users(id),
        note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS driver_locations (
        driver_id TEXT PRIMARY KEY REFERENCES drivers(id) ON DELETE CASCADE,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        heading REAL DEFAULT 0,
        accuracy REAL DEFAULT 10,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS trips (
        id TEXT PRIMARY KEY,
        order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        driver_id TEXT NOT NULL REFERENCES drivers(id),
        customer_id TEXT NOT NULL REFERENCES customers(id),
        start_lat REAL NOT NULL,
        start_lng REAL NOT NULL,
        end_lat REAL,
        end_lng REAL,
        distance_km REAL NOT NULL DEFAULT 0,
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        waiting_seconds INTEGER NOT NULL DEFAULT 0,
        idle_wait_seconds INTEGER NOT NULL DEFAULT 0,
        idle_wait_charge INTEGER NOT NULL DEFAULT 0,
        last_moved_at TEXT,
        final_price INTEGER NOT NULL DEFAULT 0,
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        ended_at TEXT
      );

      CREATE TABLE IF NOT EXISTS trip_locations (
        id TEXT PRIMARY KEY,
        trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        accuracy REAL DEFAULT 10,
        speed_kmh REAL DEFAULT 0,
        accepted INTEGER NOT NULL DEFAULT 1,
        recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        amount INTEGER NOT NULL,
        method TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        confirmed_by TEXT REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS ratings (
        id TEXT PRIMARY KEY,
        order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        from_user_id TEXT NOT NULL REFERENCES users(id),
        to_driver_id TEXT NOT NULL REFERENCES drivers(id),
        score INTEGER NOT NULL,
        comment TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'info',
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS complaints (
        id TEXT PRIMARY KEY,
        order_id TEXT REFERENCES orders(id),
        user_id TEXT NOT NULL REFERENCES users(id),
        subject TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS admin_logs (
        id TEXT PRIMARY KEY,
        admin_id TEXT NOT NULL REFERENCES users(id),
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS waiting_sessions (
        id TEXT PRIMARY KEY,
        order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        driver_id TEXT,
        customer_id TEXT,
        arrived_at TEXT NOT NULL DEFAULT (datetime('now')),
        free_wait_started_at TEXT,
        free_wait_seconds INTEGER NOT NULL DEFAULT 60,
        paid_wait_started_at TEXT,
        wait_rate_per_min INTEGER NOT NULL DEFAULT 3000,
        ended_at TEXT,
        billable_wait_seconds INTEGER NOT NULL DEFAULT 0,
        paid_minutes INTEGER NOT NULL DEFAULT 0,
        total_charge INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active'
      );

      CREATE TABLE IF NOT EXISTS waiting_charges (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL REFERENCES waiting_sessions(id) ON DELETE CASCADE,
        paid_minutes INTEGER NOT NULL,
        rate_per_min INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS route_history (
        id TEXT PRIMARY KEY,
        order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
        route_type TEXT NOT NULL DEFAULT 'primary',
        distance_km REAL NOT NULL,
        duration_min INTEGER NOT NULL,
        geometry TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS trip_gps_points (
        id TEXT PRIMARY KEY,
        trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        accuracy REAL DEFAULT 10,
        speed_kmh REAL DEFAULT 0,
        accepted INTEGER NOT NULL DEFAULT 1,
        recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        sender_id TEXT NOT NULL REFERENCES users(id),
        sender_role TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS call_logs (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        caller_id TEXT NOT NULL REFERENCES users(id),
        callee_id TEXT NOT NULL REFERENCES users(id),
        status TEXT NOT NULL DEFAULT 'initiated',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS cargo_types (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        base_fare INTEGER NOT NULL,
        per_km_rate INTEGER NOT NULL,
        max_weight_kg INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cargo_vehicles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        capacity_kg INTEGER NOT NULL,
        base_fare INTEGER NOT NULL,
        per_km_rate INTEGER NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS cargo_orders (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customers(id),
        driver_id TEXT REFERENCES drivers(id),
        vehicle_type_id TEXT NOT NULL REFERENCES cargo_vehicles(id),
        cargo_type TEXT NOT NULL,
        weight_kg INTEGER NOT NULL,
        dimensions TEXT,
        notes TEXT,
        receiver_name TEXT NOT NULL,
        receiver_phone TEXT NOT NULL,
        pickup_address TEXT NOT NULL,
        dropoff_address TEXT NOT NULL,
        pickup_lat REAL NOT NULL,
        pickup_lng REAL NOT NULL,
        dropoff_lat REAL NOT NULL,
        dropoff_lng REAL NOT NULL,
        distance_km REAL NOT NULL,
        estimated_price INTEGER NOT NULL,
        loader_needed INTEGER NOT NULL DEFAULT 0,
        floor_carry INTEGER NOT NULL DEFAULT 0,
        delivery_otp TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'searching',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS cargo_photos (
        id TEXT PRIMARY KEY,
        cargo_order_id TEXT NOT NULL REFERENCES cargo_orders(id) ON DELETE CASCADE,
        photo_url TEXT NOT NULL,
        photo_type TEXT NOT NULL DEFAULT 'cargo',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS notification_settings (
        id TEXT PRIMARY KEY,
        sound_enabled INTEGER NOT NULL DEFAULT 1,
        vibration_enabled INTEGER NOT NULL DEFAULT 1,
        repeat_interval_sec INTEGER NOT NULL DEFAULT 8,
        chat_enabled INTEGER NOT NULL DEFAULT 1,
        call_enabled INTEGER NOT NULL DEFAULT 1,
        cargo_enabled INTEGER NOT NULL DEFAULT 1,
        gps_calc_enabled INTEGER NOT NULL DEFAULT 1,
        route_mode TEXT NOT NULL DEFAULT 'alternative'
      );

      CREATE TABLE IF NOT EXISTS notification_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        order_id TEXT,
        channel TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS driver_wallets (
        id TEXT PRIMARY KEY,
        driver_id TEXT UNIQUE NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        balance INTEGER NOT NULL DEFAULT 0,
        reserved_balance INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'UZS',
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS driver_transactions (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        wallet_id TEXT NOT NULL REFERENCES driver_wallets(id) ON DELETE CASCADE,
        order_id TEXT,
        transaction_type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance_before INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        reference_id TEXT,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'completed',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS commission_settings (
        id TEXT PRIMARY KEY,
        commission_percentage REAL NOT NULL DEFAULT 10,
        minimum_balance INTEGER NOT NULL DEFAULT 5000,
        topup_limit INTEGER NOT NULL DEFAULT 5000000,
        effective_from TEXT NOT NULL DEFAULT (datetime('now')),
        updated_by TEXT REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS order_commissions (
        id TEXT PRIMARY KEY,
        order_id TEXT UNIQUE NOT NULL,
        driver_id TEXT NOT NULL REFERENCES drivers(id),
        order_amount INTEGER NOT NULL,
        commission_percentage REAL NOT NULL,
        commission_amount INTEGER NOT NULL,
        driver_amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'settled',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS wallet_topups (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        amount INTEGER NOT NULL,
        provider TEXT NOT NULL,
        provider_transaction_id TEXT UNIQUE,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS wallet_reservations (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        order_id TEXT UNIQUE NOT NULL,
        reserved_amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'reserved',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS customer_debts (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        original_amount INTEGER NOT NULL,
        paid_amount INTEGER NOT NULL DEFAULT 0,
        remaining_amount INTEGER NOT NULL,
        debt_reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'unpaid',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        paid_at TEXT
      );

      CREATE TABLE IF NOT EXISTS driver_compensations (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        compensation_amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        settled_at TEXT
      );

      CREATE TABLE IF NOT EXISTS debt_transactions (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        debt_id TEXT NOT NULL REFERENCES customer_debts(id) ON DELETE CASCADE,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        transaction_type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        payment_reference TEXT,
        status TEXT NOT NULL DEFAULT 'completed',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_orders_status_driver ON orders(status, driver_id);
      CREATE INDEX IF NOT EXISTS idx_orders_customer_status ON orders(customer_id, status);
      CREATE INDEX IF NOT EXISTS idx_trip_locations_trip_time ON trip_locations(trip_id, recorded_at);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_order_time ON chat_messages(order_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_cargo_orders_status_driver ON cargo_orders(status, driver_id);
      CREATE INDEX IF NOT EXISTS idx_drivers_online_type ON drivers(is_online, is_busy, verification_status, service_type);
      CREATE INDEX IF NOT EXISTS idx_driver_tx_driver_time ON driver_transactions(driver_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_order_commissions_driver ON order_commissions(driver_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_customer_debts_cust_status ON customer_debts(customer_id, status);
      CREATE INDEX IF NOT EXISTS idx_driver_comp_driver_status ON driver_compensations(driver_id, status);

      CREATE TABLE IF NOT EXISTS guest_sessions (
        id TEXT PRIMARY KEY,
        device_id_hash TEXT UNIQUE NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS driver_dispatch (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        dispatch_position INTEGER NOT NULL,
        distance_km REAL NOT NULL DEFAULT 0,
        eta_minutes INTEGER NOT NULL DEFAULT 1,
        offered_at TEXT NOT NULL DEFAULT (datetime('now')),
        response_deadline TEXT NOT NULL,
        response_status TEXT NOT NULL DEFAULT 'offered',
        UNIQUE(order_id, driver_id)
      );

      CREATE TABLE IF NOT EXISTS dispatch_settings (
        id TEXT PRIMARY KEY,
        first_driver_timeout_sec INTEGER NOT NULL DEFAULT 10,
        next_driver_interval_sec INTEGER NOT NULL DEFAULT 10,
        first_radius_km REAL NOT NULL DEFAULT 3,
        next_radius_km REAL NOT NULL DEFAULT 10,
        batch_size INTEGER NOT NULL DEFAULT 1,
        max_search_sec INTEGER NOT NULL DEFAULT 180,
        gps_freshness_sec INTEGER NOT NULL DEFAULT 120,
        sort_by TEXT NOT NULL DEFAULT 'road_distance'
      );

      CREATE INDEX IF NOT EXISTS idx_driver_dispatch_order_status ON driver_dispatch(order_id, response_status, dispatch_position);

      CREATE TABLE IF NOT EXISTS vehicle_brands (
        id TEXT PRIMARY KEY,
        name TEXT UNIQUE NOT NULL,
        logo_url TEXT,
        country TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS vehicle_models (
        id TEXT PRIMARY KEY,
        brand_id TEXT NOT NULL REFERENCES vehicle_brands(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        vehicle_category TEXT NOT NULL DEFAULT 'Sedan',
        market_status TEXT NOT NULL DEFAULT 'official',
        production_start_year INTEGER NOT NULL DEFAULT 2015,
        production_end_year INTEGER,
        image_url TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        is_archived INTEGER NOT NULL DEFAULT 0,
        UNIQUE(brand_id, name)
      );

      CREATE TABLE IF NOT EXISTS vehicle_trims (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL REFERENCES vehicle_models(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        UNIQUE(model_id, name)
      );

      CREATE TABLE IF NOT EXISTS vehicle_colors (
        id TEXT PRIMARY KEY,
        name_uz TEXT UNIQUE NOT NULL,
        color_hex TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS driver_vehicles (
        id TEXT PRIMARY KEY,
        driver_id TEXT UNIQUE NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        brand_id TEXT REFERENCES vehicle_brands(id),
        model_id TEXT REFERENCES vehicle_models(id),
        trim_id TEXT REFERENCES vehicle_trims(id),
        year INTEGER,
        color_id TEXT REFERENCES vehicle_colors(id),
        plate_number TEXT NOT NULL,
        vehicle_photo TEXT,
        document_photo TEXT,
        verification_status TEXT NOT NULL DEFAULT 'approved',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS driver_accounts (
        id TEXT PRIMARY KEY,
        driver_id TEXT UNIQUE NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        account_status TEXT NOT NULL DEFAULT 'active',
        must_change_password INTEGER NOT NULL DEFAULT 0,
        max_devices INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS driver_sessions (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
        device_id TEXT NOT NULL,
        refresh_token_hash TEXT UNIQUE NOT NULL,
        last_login_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        session_status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS apk_releases (
        id TEXT PRIMARY KEY,
        app_type TEXT NOT NULL,
        package_name TEXT NOT NULL,
        version_name TEXT NOT NULL,
        version_code INTEGER NOT NULL,
        download_url TEXT NOT NULL,
        release_notes TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS admin_contact_settings (
        id TEXT PRIMARY KEY,
        support_phone TEXT NOT NULL DEFAULT '+998901000001',
        telegram_url TEXT NOT NULL DEFAULT 'https://t.me/yagonataxi_admin',
        support_page_url TEXT NOT NULL DEFAULT 'https://yagonataxi.uz/support',
        require_password_change_on_first_login INTEGER NOT NULL DEFAULT 0,
        default_max_devices INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS admin_accounts (
        id TEXT PRIMARY KEY,
        user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        must_change_password INTEGER NOT NULL DEFAULT 1,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        last_login_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS branding_settings (
        id TEXT PRIMARY KEY,
        primary_logo_url TEXT NOT NULL DEFAULT '/favicon.svg',
        customer_logo_url TEXT NOT NULL DEFAULT '/favicon.svg',
        driver_logo_url TEXT NOT NULL DEFAULT '/favicon.svg',
        admin_logo_url TEXT NOT NULL DEFAULT '/favicon.svg',
        favicon_url TEXT NOT NULL DEFAULT '/favicon.svg',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_vehicle_models_brand ON vehicle_models(brand_id, is_archived, is_active);
      CREATE INDEX IF NOT EXISTS idx_driver_sessions_driver_status ON driver_sessions(driver_id, session_status);
      CREATE INDEX IF NOT EXISTS idx_driver_accounts_username ON driver_accounts(username);
    `);
  }

  private seedInitialData() {
    const existingRoles = this.db.prepare('SELECT COUNT(*) as cnt FROM roles').get() as {
      cnt: number;
    };
    if (existingRoles.cnt === 0) {
      this.db.prepare(`INSERT INTO roles (name) VALUES ('customer'), ('driver'), ('admin')`).run();
    }

    const isTestMode =
      process.env.NODE_ENV === 'test' ||
      process.env.SEED_DEMO === 'true' ||
      process.argv.some((a) => a.includes('test'));

    const existingUsers = this.db.prepare('SELECT COUNT(*) as cnt FROM users').get() as {
      cnt: number;
    };
    if (existingUsers.cnt > 0) {
      if (!isTestMode) {
        this.cleanupDemoData();
      }
      return;
    }

    const getRoleId = (name: string) =>
      (this.db.prepare('SELECT id FROM roles WHERE name = ?').get(name) as { id: number }).id;

    const rCustomer = getRoleId('customer');
    const rDriver = getRoleId('driver');
    const rAdmin = getRoleId('admin');

    const defaultPass = hashPassword('123456');

    const insertUser = this.db.prepare(
      `INSERT INTO users (id, phone, first_name, last_name, password_hash, language) VALUES (?, ?, ?, ?, ?, 'uz')`,
    );
    const assignRole = this.db.prepare(
      `INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`,
    );

    // 1. Admin user
    insertUser.run('usr_admin', '+998901000001', 'Sardor', 'Karimov', defaultPass);
    assignRole.run('usr_admin', rAdmin);
    assignRole.run('usr_admin', rCustomer);

    if (isTestMode) {
      // 2. Customer user (test only)
      insertUser.run('usr_cust_1', '+998901000002', 'Aziza', 'Rahimova', defaultPass);
      assignRole.run('usr_cust_1', rCustomer);
      this.db
        .prepare(`INSERT INTO customers (id, user_id, rating, total_orders) VALUES (?, ?, 4.95, 14)`)
        .run('cust_1', 'usr_cust_1');

      // 3. Approved Driver 1 (test only)
      insertUser.run('usr_drv_1', '+998901000003', 'Jasur', 'Toshmatov', defaultPass);
      assignRole.run('usr_drv_1', rDriver);
      assignRole.run('usr_drv_1', rCustomer);
      this.db
        .prepare(`INSERT INTO customers (id, user_id, rating, total_orders) VALUES (?, ?, 5.0, 3)`)
        .run('cust_drv1', 'usr_drv_1');
      this.db
        .prepare(
          `INSERT INTO drivers (id, user_id, passport_number, license_number, verification_status, is_online, is_busy, rating, total_trips, daily_earnings, total_earnings)
           VALUES (?, ?, 'AA1234567', 'DL998877', 'approved', 1, 0, 4.92, 128, 185000, 14250000)`,
        )
        .run('drv_1', 'usr_drv_1');
      this.db
        .prepare(
          `INSERT INTO vehicles (id, driver_id, brand, model, plate_number, color)
           VALUES ('veh_1', 'drv_1', 'Chevrolet', 'Cobalt', '01 A 777 AA', 'Oq')`,
        )
        .run();
      this.db
        .prepare(
          `INSERT INTO driver_locations (driver_id, lat, lng, heading) VALUES ('drv_1', 41.3111, 69.2797, 45)`,
        )
        .run();
    }

    if (isTestMode) {
      // 4. Approved Driver 2 (test only)
      insertUser.run('usr_drv_2', '+998901000004', 'Bobur', 'Aliyev', defaultPass);
    assignRole.run('usr_drv_2', rDriver);
    this.db
      .prepare(
        `INSERT INTO drivers (id, user_id, passport_number, license_number, verification_status, is_online, is_busy, rating, total_trips, daily_earnings, total_earnings)
         VALUES (?, ?, 'AB7654321', 'DL554433', 'approved', 1, 0, 4.85, 84, 142000, 9600000)`,
      )
      .run('drv_2', 'usr_drv_2');
    this.db
      .prepare(
        `INSERT INTO vehicles (id, driver_id, brand, model, plate_number, color)
         VALUES ('veh_2', 'drv_2', 'Chevrolet', 'Gentra', '01 B 505 BB', 'Qora')`,
      )
      .run();
    this.db
      .prepare(
        `INSERT INTO driver_locations (driver_id, lat, lng, heading) VALUES ('drv_2', 41.2995, 69.2401, 120)`,
      )
      .run();

    // 5. Pending Driver (for Admin verification demo)
    insertUser.run('usr_drv_3', '+998901000005', 'Dilshod', 'Nazarov', defaultPass);
    assignRole.run('usr_drv_3', rDriver);
    this.db
      .prepare(
        `INSERT INTO drivers (id, user_id, passport_number, license_number, verification_status, is_online, is_busy, rating, total_trips, daily_earnings, total_earnings)
         VALUES (?, ?, 'AC9871234', 'DL112233', 'pending', 0, 0, 5.0, 0, 0, 0)`,
      )
      .run('drv_3', 'usr_drv_3');
    this.db
      .prepare(
        `INSERT INTO vehicles (id, driver_id, brand, model, plate_number, color)
         VALUES ('veh_3', 'drv_3', 'BYD', 'Chazor', '01 C 321 CC', 'Kumushrang')`,
      )
      .run();
    this.db
      .prepare(
        `INSERT INTO driver_documents (id, driver_id, doc_type, doc_number, status)
         VALUES ('doc_1', 'drv_3', 'passport', 'AC9871234', 'pending'),
                ('doc_2', 'drv_3', 'license', 'DL112233', 'pending')`,
      )
      .run();
    }

    // 6. Tariffs (Standart: 2km=5000, +1400/km, wait 3000/min (50/s); Komfort: 2km=6000, +2400/km, wait 4500/min (75/s))
    this.db
      .prepare(
        `INSERT OR IGNORE INTO tariffs (id, name, zone, base_fare, included_km, per_km_rate, min_fare, free_wait_seconds, wait_rate_per_min, idle_wait_rate_per_min, cancel_fee, is_active)
         VALUES ('tar_standard', 'Standart', 'Toshkent', 7000, 2, 2900, 7000, 60, 3000, 3000, 0, 1),
                ('tar_comfort', 'Komfort', 'Toshkent', 9500, 2, 3900, 9500, 60, 4500, 4500, 3000, 1),
                ('tar_business', 'Biznes', 'Toshkent', 15000, 2, 5500, 15000, 60, 6000, 6000, 5000, 1)`,
      )
      .run();

    // 6b. Notification & Platform Settings + Cargo Vehicles & Types
    this.db
      .prepare(
        `INSERT OR IGNORE INTO notification_settings (id, sound_enabled, vibration_enabled, repeat_interval_sec, chat_enabled, call_enabled, cargo_enabled, gps_calc_enabled, route_mode)
         VALUES ('default', 1, 1, 8, 1, 1, 1, 1, 'alternative')`,
      )
      .run();

    this.db
      .prepare(
        `INSERT OR IGNORE INTO commission_settings (id, commission_percentage, minimum_balance, topup_limit)
         VALUES ('default', 10, 5000, 5000000)`,
      )
      .run();

    this.db
      .prepare(
        `INSERT OR IGNORE INTO dispatch_settings (id, first_driver_timeout_sec, next_driver_interval_sec, first_radius_km, next_radius_km, batch_size, max_search_sec, gps_freshness_sec, sort_by)
         VALUES ('default', 10, 10, 3, 10, 1, 180, 120, 'road_distance')`,
      )
      .run();

    if (isTestMode) {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO driver_wallets (id, driver_id, balance, reserved_balance, currency, status)
           VALUES ('wal_1', 'drv_1', 100000, 0, 'UZS', 'active'),
                  ('wal_2', 'drv_2', 50000, 0, 'UZS', 'active'),
                  ('wal_3', 'drv_3', 0, 0, 'UZS', 'active')`,
        )
        .run();

      this.db
        .prepare(
          `INSERT OR IGNORE INTO driver_transactions (id, driver_id, wallet_id, transaction_type, amount, balance_before, balance_after, reference_id, description, status)
           VALUES ('tx_seed_1', 'drv_1', 'wal_1', 'topup', 100000, 0, 100000, 'init_seed_1', 'Boshlang‘ich balans', 'completed'),
                  ('tx_seed_2', 'drv_2', 'wal_2', 'topup', 50000, 0, 50000, 'init_seed_2', 'Boshlang‘ich balans', 'completed')`,
        )
        .run();
    }

    this.db
      .prepare(
        `INSERT OR IGNORE INTO cargo_vehicles (id, name, capacity_kg, base_fare, per_km_rate, is_active)
         VALUES ('cveh_light', 'Yengil avtomobil', 150, 10000, 3000, 1),
                ('cveh_wagon', 'Universal avtomobil', 350, 15000, 3500, 1),
                ('cveh_damas', 'Damas / Kichik furgon', 700, 25000, 4500, 1),
                ('cveh_van', 'Yuk tashuvchi furgon', 1500, 45000, 6000, 1),
                ('cveh_truck', 'Katta yuk avtomobili', 5000, 90000, 9000, 1)`,
      )
      .run();

    this.db
      .prepare(
        `INSERT OR IGNORE INTO cargo_types (id, name, base_fare, per_km_rate, max_weight_kg)
         VALUES ('ctype_box', 'Quti va posilka', 0, 0, 100),
                ('ctype_furniture', 'Mebel va texnika', 15000, 0, 2000),
                ('ctype_build', 'Qurilish materiallari', 20000, 500, 5000)`,
      )
      .run();

    if (isTestMode) {
      // 7. Sample Completed Orders & Trips (test only)
      const snap = JSON.stringify({
      id: 'tar_standard',
      name: 'Standart',
      zone: 'Toshkent',
      base_fare: 5000,
      per_km_rate: 2000,
      min_fare: 5000,
      free_wait_seconds: 60,
      wait_rate_per_min: 0,
      cancel_fee: 0,
    });

    this.db
      .prepare(
        `INSERT INTO orders (id, customer_id, driver_id, tariff_id, tariff_snapshot, pickup_address, dropoff_address, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, estimated_distance_km, estimated_price, payment_method, status, created_at, updated_at)
         VALUES
         ('ord_demo_1', 'cust_1', 'drv_1', 'tar_standard', ?, 'Amir Temur xiyoboni', 'Chorsu bozori', 41.3111, 69.2797, 41.3265, 69.2345, 5.4, 15800, 'cash', 'completed', datetime('now', '-2 hours'), datetime('now', '-1 hour')),
         ('ord_demo_2', 'cust_1', 'drv_2', 'tar_standard', ?, 'Tashkent City', 'Aeroport Terminal 2', 41.3168, 69.2485, 41.2579, 69.2812, 8.0, 21000, 'card', 'completed', datetime('now', '-1 day'), datetime('now', '-23 hours'))`,
      )
      .run(snap, snap);

    this.db
      .prepare(
        `INSERT INTO trips (id, order_id, driver_id, customer_id, start_lat, start_lng, end_lat, end_lng, distance_km, duration_seconds, waiting_seconds, final_price, started_at, ended_at)
         VALUES
         ('trip_demo_1', 'ord_demo_1', 'drv_1', 'cust_1', 41.3111, 69.2797, 41.3265, 69.2345, 5.4, 840, 45, 15800, datetime('now', '-2 hours'), datetime('now', '-1 hour')),
         ('trip_demo_2', 'ord_demo_2', 'drv_2', 'cust_1', 41.3168, 69.2485, 41.2579, 69.2812, 8.0, 1120, 30, 21000, datetime('now', '-1 day'), datetime('now', '-23 hours'))`,
      )
      .run();

    this.db
      .prepare(
        `INSERT INTO payments (id, order_id, amount, method, status, confirmed_by)
         VALUES
         ('pay_demo_1', 'ord_demo_1', 15800, 'cash', 'paid', 'usr_drv_1'),
         ('pay_demo_2', 'ord_demo_2', 21000, 'card', 'paid', 'usr_cust_1')`,
      )
      .run();

    this.db
      .prepare(
        `INSERT INTO ratings (id, order_id, from_user_id, to_driver_id, score, comment)
         VALUES ('rat_demo_1', 'ord_demo_1', 'usr_cust_1', 'drv_1', 5, 'Juda tez va madaniyatli haydovchi!')`,
      )
      .run();

    this.db
      .prepare(
        `INSERT INTO complaints (id, order_id, user_id, subject, description, status)
         VALUES ('cmp_demo_1', 'ord_demo_2', 'usr_cust_1', 'Konditsioner', 'Safar davomida konditsioner yoqilmadi', 'open')`,
      )
      .run();
    }

    // Suppress unused import lint if any
    void createHash;
  }

  private cleanupDemoData() {
    try {
      const demoOrderIds = ['ord_demo_1', 'ord_demo_2'];
      for (const oid of demoOrderIds) {
        this.db.prepare(`DELETE FROM ratings WHERE order_id = ?`).run(oid);
        this.db.prepare(`DELETE FROM complaints WHERE order_id = ?`).run(oid);
        this.db.prepare(`DELETE FROM payments WHERE order_id = ?`).run(oid);
        this.db.prepare(`DELETE FROM trips WHERE order_id = ?`).run(oid);
        this.db.prepare(`DELETE FROM orders WHERE id = ?`).run(oid);
      }
      this.db.prepare(`DELETE FROM driver_transactions WHERE id IN ('tx_seed_1', 'tx_seed_2')`).run();
      this.db.prepare(`DELETE FROM driver_wallets WHERE id IN ('wal_1', 'wal_2', 'wal_3')`).run();
      for (const did of ['drv_1', 'drv_2', 'drv_3']) {
        const hasOrders = this.db.prepare(`SELECT 1 FROM orders WHERE driver_id = ? LIMIT 1`).get(did);
        if (!hasOrders) {
          this.db.prepare(`DELETE FROM driver_documents WHERE driver_id = ?`).run(did);
          this.db.prepare(`DELETE FROM driver_locations WHERE driver_id = ?`).run(did);
          this.db.prepare(`DELETE FROM vehicles WHERE driver_id = ?`).run(did);
          this.db.prepare(`DELETE FROM drivers WHERE id = ?`).run(did);
        }
      }
      for (const cid of ['cust_1', 'cust_drv1']) {
        const hasOrders = this.db.prepare(`SELECT 1 FROM orders WHERE customer_id = ? LIMIT 1`).get(cid);
        if (!hasOrders) {
          this.db.prepare(`DELETE FROM customers WHERE id = ?`).run(cid);
        }
      }
      for (const uid of ['usr_cust_1', 'usr_drv_1', 'usr_drv_2', 'usr_drv_3']) {
        const hasDrv = this.db.prepare(`SELECT 1 FROM drivers WHERE user_id = ? LIMIT 1`).get(uid);
        const hasCust = this.db.prepare(`SELECT 1 FROM customers WHERE user_id = ? LIMIT 1`).get(uid);
        if (!hasDrv && !hasCust) {
          this.db.prepare(`DELETE FROM user_roles WHERE user_id = ?`).run(uid);
          this.db.prepare(`DELETE FROM users WHERE id = ?`).run(uid);
        }
      }
    } catch {
      // Ignore cleanup errors if referenced by user data
    }
  }

  private seedVehicleCatalogAndApk() {
    const existingBrands = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM vehicle_brands`)
      .get() as { cnt: number };

    if (existingBrands.cnt === 0) {
      const insBrand = this.db.prepare(
        `INSERT OR IGNORE INTO vehicle_brands (id, name, country, is_active, is_archived) VALUES (?, ?, ?, 1, 0)`,
      );
      const brands: Array<[string, string, string]> = [
        ['brand_chevrolet', 'Chevrolet', 'USA / Uzbekistan'],
        ['brand_byd', 'BYD', 'China'],
        ['brand_kia', 'Kia', 'South Korea'],
        ['brand_hyundai', 'Hyundai', 'South Korea'],
        ['brand_toyota', 'Toyota', 'Japan'],
        ['brand_chery', 'Chery', 'China'],
        ['brand_haval', 'Haval', 'China'],
        ['brand_volkswagen', 'Volkswagen', 'Germany'],
        ['brand_mercedes', 'Mercedes-Benz', 'Germany'],
        ['brand_bmw', 'BMW', 'Germany'],
        ['brand_lixiang', 'Lixiang', 'China'],
        ['brand_geely', 'Geely', 'China'],
        ['brand_jetour', 'Jetour', 'China'],
        ['brand_gac', 'GAC', 'China'],
        ['brand_honda', 'Honda', 'Japan'],
        ['brand_nissan', 'Nissan', 'Japan'],
        ['brand_renault', 'Renault', 'France'],
        ['brand_ford', 'Ford', 'USA'],
        ['brand_tesla', 'Tesla', 'USA'],
        ['brand_changan', 'Changan', 'China'],
        ['brand_exeed', 'Exeed', 'China'],
      ];
      for (const b of brands) insBrand.run(...b);

      const insModel = this.db.prepare(
        `INSERT OR IGNORE INTO vehicle_models (id, brand_id, name, vehicle_category, market_status, production_start_year, production_end_year)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      const insTrim = this.db.prepare(
        `INSERT OR IGNORE INTO vehicle_trims (id, model_id, name) VALUES (?, ?, ?)`,
      );

      // Chevrolet Official Uzbekistan Lineup
      const chevOfficial: Array<[string, string, string, number, number | null, string[]]> = [
        ['mod_chev_cobalt', 'Cobalt', 'Sedan', 2013, null, ['GS/16', 'GX-Style AT', 'Midnight']],
        ['mod_chev_onix', 'Onix', 'Sedan', 2023, null, ['LS MT', 'LTZ Turbo', 'Premier 2']],
        ['mod_chev_tracker', 'Tracker', 'Crossover', 2022, null, ['LS', 'LTZ', 'Premier']],
        ['mod_chev_captiva', 'Captiva', 'SUV', 2023, null, ['LT2', 'Premier']],
        ['mod_chev_equinox', 'Equinox PHEV Activ', 'Crossover', 2024, null, ['Activ PHEV', 'RS']],
        ['mod_chev_traverse', 'Traverse', 'SUV', 2022, null, ['LT', 'Premier']],
        ['mod_chev_tahoe', 'Tahoe', 'SUV', 2021, null, ['RST', 'High Country']],
        ['mod_chev_suburban', 'Suburban', 'SUV', 2021, null, ['Premier', 'High Country']],
        ['mod_chev_damas', 'Damas', 'Mikroavtobus', 1996, null, ['Van', 'Deluxe']],
        ['mod_chev_damas_max', 'Damas Move & Max', 'Miniven', 2024, null, ['Move', 'Max']],
        ['mod_chev_labo', 'Labo', 'Yuk avtomobili', 1996, null, ['Standard', 'Long']],
      ];
      for (const [id, name, cat, sy, ey, trims] of chevOfficial) {
        insModel.run(id, 'brand_chevrolet', name, cat, 'official', sy, ey);
        trims.forEach((tr, idx) => insTrim.run(`${id}_t${idx + 1}`, id, tr));
      }

      // Chevrolet Used / Discontinued Market Models
      const chevUsed: Array<[string, string, string, number, number, string[]]> = [
        ['mod_chev_nexia1', 'Nexia 1', 'Sedan', 1996, 2008, ['GL', 'GLE']],
        ['mod_chev_nexia2', 'Nexia 2', 'Sedan', 2008, 2016, ['SOHC', 'DOHC']],
        ['mod_chev_nexia3', 'Nexia 3', 'Sedan', 2016, 2023, ['2-pozitsiya', '4-pozitsiya AT']],
        ['mod_chev_lacetti', 'Lacetti', 'Sedan', 2008, 2013, ['1-pozitsiya', '3-pozitsiya']],
        ['mod_chev_gentra', 'Gentra', 'Sedan', 2013, 2024, ['SX', 'CDX Elegant AT']],
        ['mod_chev_spark', 'Spark', 'Hatchback', 2010, 2022, ['LS', 'LTZ AT']],
        ['mod_chev_matiz', 'Matiz', 'Hatchback', 2001, 2018, ['MX', 'Best']],
        ['mod_chev_malibu', 'Malibu', 'Sedan', 2012, 2024, ['LT', 'Premier Turbo']],
        ['mod_chev_epica', 'Epica', 'Sedan', 2007, 2012, ['LS', 'LT']],
        ['mod_chev_orlando', 'Orlando', 'Miniven', 2014, 2018, ['LS', 'LTZ']],
      ];
      for (const [id, name, cat, sy, ey, trims] of chevUsed) {
        insModel.run(id, 'brand_chevrolet', name, cat, 'used_market', sy, ey);
        trims.forEach((tr, idx) => insTrim.run(`${id}_t${idx + 1}`, id, tr));
      }

      // Starter models for popular brands (BYD, Kia, Hyundai, Chery)
      insModel.run('mod_byd_song', 'brand_byd', 'Song Plus DM-i', 'Crossover', 'official', 2022, null);
      insTrim.run('mod_byd_song_t1', 'mod_byd_song', 'Flagship');
      insModel.run('mod_byd_chazor', 'brand_byd', 'Chazor', 'Sedan', 'official', 2023, null);
      insTrim.run('mod_byd_chazor_t1', 'mod_byd_chazor', '120km Flagship');
      insModel.run('mod_kia_k5', 'brand_kia', 'K5', 'Sedan', 'official', 2020, null);
      insTrim.run('mod_kia_k5_t1', 'mod_kia_k5', 'Prestige');
      insModel.run('mod_hyundai_sonata', 'brand_hyundai', 'Sonata', 'Sedan', 'official', 2020, null);
      insTrim.run('mod_hyundai_sonata_t1', 'mod_hyundai_sonata', 'Style');
    }

    const existingColors = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM vehicle_colors`)
      .get() as { cnt: number };
    if (existingColors.cnt === 0) {
      const insColor = this.db.prepare(
        `INSERT OR IGNORE INTO vehicle_colors (id, name_uz, color_hex, is_active) VALUES (?, ?, ?, 1)`,
      );
      const colors: Array<[string, string, string]> = [
        ['col_oq', 'Oq', '#ffffff'],
        ['col_qora', 'Qora', '#0f172a'],
        ['col_kumush', 'Kumushrang', '#cbd5e1'],
        ['col_kulrang', 'Kulrang', '#94a3b8'],
        ['col_toq_kulrang', 'To‘q kulrang', '#475569'],
        ['col_kok', 'Ko‘k', '#2563eb'],
        ['col_toq_kok', 'To‘q ko‘k', '#1e3a8a'],
        ['col_qizil', 'Qizil', '#dc2626'],
        ['col_bordo', 'Bordo', '#7f1d1d'],
        ['col_yashil', 'Yashil', '#16a34a'],
        ['col_toq_yashil', 'To‘q yashil', '#14532d'],
        ['col_bej', 'Bej', '#e7dcc8'],
        ['col_oltin', 'Oltinrang', '#eab308'],
        ['col_jigarrang', 'Jigarrang', '#78350f'],
        ['col_sariq', 'Sariq', '#facc15'],
        ['col_toq_sariq', 'To‘q sariq', '#ea580c'],
      ];
      for (const c of colors) insColor.run(...c);
    }

    this.db
      .prepare(
        `INSERT OR IGNORE INTO admin_contact_settings (id, support_phone, telegram_url, support_page_url, require_password_change_on_first_login, default_max_devices)
         VALUES ('default', '+998901000001', 'https://t.me/yagonataxi_admin', 'https://yagonataxi.uz/support', 0, 1)`,
      )
      .run();

    this.db
      .prepare(
        `INSERT OR IGNORE INTO branding_settings (id) VALUES ('default')`,
      )
      .run();

    const existingAdminAcc = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM admin_accounts`)
      .get() as { cnt: number };
    if (existingAdminAcc.cnt === 0) {
      const adminUser = this.db
        .prepare(
          `SELECT u.id FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id
           WHERE r.name = 'admin' LIMIT 1`,
        )
        .get() as { id: string } | undefined;
      if (adminUser) {
        const initUser = process.env.ADMIN_INIT_USERNAME || 'Admin9797';
        const initPass = process.env.ADMIN_INIT_PASSWORD || 'admin1997';
        this.db
          .prepare(
            `INSERT OR IGNORE INTO admin_accounts (id, user_id, username, password_hash, must_change_password)
             VALUES ('adm_acc_1', ?, ?, ?, 1)`,
          )
          .run(adminUser.id, initUser, hashPassword(initPass));
      }
    }

    const existingApks = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM apk_releases`)
      .get() as { cnt: number };
    if (existingApks.cnt === 0) {
      this.db
        .prepare(
          `INSERT INTO apk_releases (id, app_type, package_name, version_name, version_code, download_url, release_notes)
           VALUES
           ('apk_cust_1', 'customer', 'uz.yagonataxi.customer', '1.0.0', 1, 'https://github.com/Tuxtamurod-Jurayev/new-taxi/actions', 'Yagona Taxi Mijoz APK v1.0.0'),
           ('apk_drv_1', 'driver', 'uz.yagonataxi.driver', '1.0.0', 1, 'https://github.com/Tuxtamurod-Jurayev/new-taxi/actions', 'Taxi Haydovchi APK v1.0.0')`,
        )
        .run();
    }
  }
}
