-- Yagona Taxi — Production PostgreSQL + PostGIS Schema
-- Matches all 17 core tables from Technical Specification (Section 10)

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  password_hash TEXT,
  avatar_url TEXT,
  language TEXT NOT NULL DEFAULT 'uz',
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL CHECK (name IN ('customer', 'driver', 'admin'))
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  total_orders INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  passport_number TEXT NOT NULL,
  license_number TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected', 'blocked')),
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  is_busy BOOLEAN NOT NULL DEFAULT FALSE,
  rating NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  total_trips INTEGER NOT NULL DEFAULT 0,
  daily_earnings BIGINT NOT NULL DEFAULT 0,
  total_earnings BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS tariffs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  zone TEXT NOT NULL DEFAULT 'Toshkent',
  base_fare INTEGER NOT NULL DEFAULT 5000,
  per_km_rate INTEGER NOT NULL DEFAULT 2000,
  min_fare INTEGER NOT NULL DEFAULT 5000,
  free_wait_seconds INTEGER NOT NULL DEFAULT 60,
  wait_rate_per_min INTEGER NOT NULL DEFAULT 0,
  cancel_fee INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  driver_id TEXT REFERENCES drivers(id),
  tariff_id TEXT NOT NULL REFERENCES tariffs(id),
  tariff_snapshot JSONB NOT NULL,
  pickup_address TEXT NOT NULL,
  dropoff_address TEXT NOT NULL,
  pickup_lat DOUBLE PRECISION NOT NULL,
  pickup_lng DOUBLE PRECISION NOT NULL,
  dropoff_lat DOUBLE PRECISION NOT NULL,
  dropoff_lng DOUBLE PRECISION NOT NULL,
  pickup_geom GEOGRAPHY(Point, 4326),
  dropoff_geom GEOGRAPHY(Point, 4326),
  estimated_distance_km NUMERIC(8,3) NOT NULL,
  estimated_price INTEGER NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'card', 'ewallet')),
  status TEXT NOT NULL DEFAULT 'searching' CHECK (
    status IN ('searching', 'accepted', 'arriving', 'arrived', 'waiting', 'in_progress', 'completed', 'cancelled')
  ),
  arrived_at TIMESTAMPTZ,
  free_wait_ends_at TIMESTAMPTZ,
  cancelled_by TEXT,
  cancel_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_driver ON orders(driver_id);

CREATE TABLE IF NOT EXISTS order_status_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by TEXT NOT NULL REFERENCES users(id),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS driver_locations (
  driver_id TEXT PRIMARY KEY REFERENCES drivers(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  heading DOUBLE PRECISION DEFAULT 0,
  accuracy DOUBLE PRECISION DEFAULT 10,
  location GEOGRAPHY(Point, 4326),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  driver_id TEXT NOT NULL REFERENCES drivers(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  start_lat DOUBLE PRECISION NOT NULL,
  start_lng DOUBLE PRECISION NOT NULL,
  end_lat DOUBLE PRECISION,
  end_lng DOUBLE PRECISION,
  distance_km NUMERIC(8,3) NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  waiting_seconds INTEGER NOT NULL DEFAULT 0,
  final_price INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS trip_locations (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  accuracy DOUBLE PRECISION DEFAULT 10,
  speed_kmh DOUBLE PRECISION DEFAULT 0,
  accepted BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'ewallet')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  confirmed_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ratings (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_user_id TEXT NOT NULL REFERENCES users(id),
  to_driver_id TEXT NOT NULL REFERENCES drivers(id),
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO roles (name) VALUES ('customer'), ('driver'), ('admin') ON CONFLICT DO NOTHING;


-- TZ 2.0 Extensions
ALTER TABLE orders ADD COLUMN IF NOT EXISTS destination_type TEXT NOT NULL DEFAULT 'standard' CHECK (destination_type IN ('standard', 'open_trip'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS selected_route_geometry JSONB;

CREATE TABLE IF NOT EXISTS waiting_sessions (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  arrived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  free_wait_seconds INTEGER NOT NULL DEFAULT 60,
  wait_rate_per_min INTEGER NOT NULL DEFAULT 500,
  ended_at TIMESTAMPTZ,
  paid_minutes INTEGER NOT NULL DEFAULT 0,
  total_charge INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS waiting_charges (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES waiting_sessions(id) ON DELETE CASCADE,
  paid_minutes INTEGER NOT NULL,
  rate_per_min INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS route_history (
  id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  route_type TEXT NOT NULL DEFAULT 'primary',
  distance_km NUMERIC(8,3) NOT NULL,
  duration_min INTEGER NOT NULL,
  geometry JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trip_gps_points (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  accuracy DOUBLE PRECISION DEFAULT 10,
  speed_kmh DOUBLE PRECISION DEFAULT 0,
  accepted BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id),
  sender_role TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS call_logs (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  caller_id TEXT NOT NULL REFERENCES users(id),
  callee_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'initiated',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  is_active BOOLEAN NOT NULL DEFAULT TRUE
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
  pickup_lat DOUBLE PRECISION NOT NULL,
  pickup_lng DOUBLE PRECISION NOT NULL,
  dropoff_lat DOUBLE PRECISION NOT NULL,
  dropoff_lng DOUBLE PRECISION NOT NULL,
  distance_km NUMERIC(8,3) NOT NULL,
  estimated_price INTEGER NOT NULL,
  loader_needed BOOLEAN NOT NULL DEFAULT FALSE,
  floor_carry INTEGER NOT NULL DEFAULT 0,
  delivery_otp TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'searching',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cargo_photos (
  id TEXT PRIMARY KEY,
  cargo_order_id TEXT NOT NULL REFERENCES cargo_orders(id) ON DELETE CASCADE,
  photo_url TEXT NOT NULL,
  photo_type TEXT NOT NULL DEFAULT 'cargo',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  vibration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  repeat_interval_sec INTEGER NOT NULL DEFAULT 8,
  chat_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  call_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  cargo_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  gps_calc_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  route_mode TEXT NOT NULL DEFAULT 'alternative'
);

CREATE TABLE IF NOT EXISTS notification_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  order_id TEXT,
  channel TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- TZ 2.1 Extensions: Service Type Isolation, Tiered Tariffs & In-Trip Idle Wait
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS service_type TEXT NOT NULL DEFAULT 'passenger' CHECK (service_type IN ('passenger', 'cargo'));
ALTER TABLE tariffs ADD COLUMN IF NOT EXISTS included_km NUMERIC(6,2) NOT NULL DEFAULT 2;
ALTER TABLE tariffs ADD COLUMN IF NOT EXISTS idle_wait_rate_per_min INTEGER NOT NULL DEFAULT 800;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS last_moved_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE trips ADD COLUMN IF NOT EXISTS idle_wait_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS idle_wait_charge INTEGER NOT NULL DEFAULT 0;


-- Composite Performance Indexes
CREATE INDEX IF NOT EXISTS idx_orders_status_driver ON orders(status, driver_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_status ON orders(customer_id, status);
CREATE INDEX IF NOT EXISTS idx_trip_locations_trip_time ON trip_locations(trip_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_chat_messages_order_time ON chat_messages(order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cargo_orders_status_driver ON cargo_orders(status, driver_id);
CREATE INDEX IF NOT EXISTS idx_drivers_online_type ON drivers(is_online, is_busy, verification_status, service_type);


-- FinTech Module: Driver Wallets, 10% Commission, Reservations & Topups
CREATE TABLE IF NOT EXISTS driver_wallets (
  id TEXT PRIMARY KEY,
  driver_id TEXT UNIQUE NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  balance BIGINT NOT NULL DEFAULT 0,
  reserved_balance BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'UZS',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS driver_transactions (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  wallet_id TEXT NOT NULL REFERENCES driver_wallets(id) ON DELETE CASCADE,
  order_id TEXT,
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN ('topup', 'commission_deduct', 'admin_credit', 'admin_debit', 'refund', 'commission_adjust')
  ),
  amount BIGINT NOT NULL,
  balance_before BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  reference_id TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS commission_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  commission_percentage NUMERIC(5,2) NOT NULL DEFAULT 10,
  minimum_balance BIGINT NOT NULL DEFAULT 5000,
  topup_limit BIGINT NOT NULL DEFAULT 5000000,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_commissions (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE NOT NULL,
  driver_id TEXT NOT NULL REFERENCES drivers(id),
  order_amount BIGINT NOT NULL,
  commission_percentage NUMERIC(5,2) NOT NULL,
  commission_amount BIGINT NOT NULL,
  driver_amount BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'settled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_topups (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('payme', 'click', 'uzum', 'admin')),
  provider_transaction_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_reservations (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  order_id TEXT UNIQUE NOT NULL,
  reserved_amount BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'settled', 'released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_driver_tx_driver_time ON driver_transactions(driver_id, created_at);
CREATE INDEX IF NOT EXISTS idx_order_commissions_driver ON order_commissions(driver_id, created_at);


-- Customer Debts, Driver Compensations & Second-by-Second Waiting Extensions
CREATE TABLE IF NOT EXISTS customer_debts (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  original_amount BIGINT NOT NULL,
  paid_amount BIGINT NOT NULL DEFAULT 0,
  remaining_amount BIGINT NOT NULL,
  debt_reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid', 'waived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS driver_compensations (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  compensation_amount BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS debt_transactions (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  debt_id TEXT NOT NULL REFERENCES customer_debts(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  transaction_type TEXT NOT NULL,
  amount BIGINT NOT NULL,
  payment_reference TEXT,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_debts_cust_status ON customer_debts(customer_id, status);
CREATE INDEX IF NOT EXISTS idx_driver_comp_driver_status ON driver_compensations(driver_id, status);
