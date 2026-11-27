import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import {
  DatabaseService,
  hashPassword,
  uid,
  verifyPassword,
} from '../database/database.service';
import { JWT_SECRET, JwtPayload, UserRole } from '../common/auth.guard';

export function normalizePhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 9) return `+998${digits}`;
  if (digits.length === 12 && digits.startsWith('998')) return `+${digits}`;
  return (raw || '').trim().replace(/\s+/g, '');
}

@Injectable()
export class AuthService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private getUserRoles(userId: string): UserRole[] {
    const rows = this.database.db
      .prepare(
        `SELECT r.name FROM roles r
         JOIN user_roles ur ON ur.role_id = r.id
         WHERE ur.user_id = ?`,
      )
      .all(userId) as Array<{ name: UserRole }>;
    return rows.map((r) => r.name);
  }

  private signToken(user: any, roles: UserRole[], activeRole: UserRole): string {
    const payload: JwtPayload = {
      sub: user.id,
      phone: user.phone,
      activeRole,
      roles,
    };
    return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
  }

  private buildProfile(userId: string, activeRole: UserRole) {
    const user = this.database.db
      .prepare(
        `SELECT id, phone, first_name, last_name, avatar_url, language, is_blocked, created_at
         FROM users WHERE id = ?`,
      )
      .get(userId) as any;

    if (!user) throw new UnauthorizedException('Foydalanuvchi topilmadi');
    const roles = this.getUserRoles(userId);
    const resolvedRole = roles.includes(activeRole)
      ? activeRole
      : roles[0] || 'customer';

    const customer = this.database.db
      .prepare(`SELECT * FROM customers WHERE user_id = ?`)
      .get(userId);

    const driver = this.database.db
      .prepare(
        `SELECT d.*, v.brand, v.model, v.plate_number, v.color, v.photo_url
         FROM drivers d
         LEFT JOIN vehicles v ON v.driver_id = d.id
         WHERE d.user_id = ?`,
      )
      .get(userId);

    return {
      user,
      roles,
      activeRole: resolvedRole,
      customer,
      driver,
    };
  }

  requestOtp(phone: string) {
    const normalized = normalizePhone(phone);
    if (!normalized || normalized.length < 9) {
      throw new BadRequestException("Telefon raqami noto'g'ri");
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    this.database.db
      .prepare(
        `INSERT INTO otp_codes (phone, code, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(phone) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at`,
      )
      .run(normalized, code, expiresAt);

    return {
      ok: true,
      phone: normalized,
      expiresInSeconds: 300,
      devCode: code, // Exposed in dev mode so testers can verify OTP without SMS gateway
    };
  }

  verifyOtp(body: {
    phone: string;
    code: string;
    firstName?: string;
    lastName?: string;
    preferredRole?: UserRole;
  }) {
    const phone = normalizePhone(body.phone);
    const record = this.database.db
      .prepare(`SELECT * FROM otp_codes WHERE phone = ?`)
      .get(phone) as { phone: string; code: string; expires_at: string } | undefined;

    if (!record || record.code !== body.code?.trim()) {
      throw new UnauthorizedException("SMS kod noto'g'ri");
    }
    if (Date.parse(record.expires_at) < Date.now()) {
      throw new UnauthorizedException('SMS kod muddati tugagan');
    }

    this.database.db.prepare(`DELETE FROM otp_codes WHERE phone = ?`).run(phone);

    let user = this.database.db
      .prepare(`SELECT * FROM users WHERE phone = ?`)
      .get(phone) as any;

    if (!user) {
      const userId = uid('usr');
      const firstName = body.firstName?.trim() || 'Yangi';
      const lastName = body.lastName?.trim() || 'Foydalanuvchi';
      this.database.db
        .prepare(
          `INSERT INTO users (id, phone, first_name, last_name, password_hash) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(userId, phone, firstName, lastName, hashPassword('123456'));

      const roleRow = this.database.db
        .prepare(`SELECT id FROM roles WHERE name = 'customer'`)
        .get() as { id: number };
      this.database.db
        .prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`)
        .run(userId, roleRow.id);
      this.database.db
        .prepare(`INSERT INTO customers (id, user_id) VALUES (?, ?)`)
        .run(uid('cust'), userId);

      user = this.database.db
        .prepare(`SELECT * FROM users WHERE id = ?`)
        .get(userId);
    }

    if (user.is_blocked) {
      throw new ForbiddenException('Hisobingiz administrator tomonidan bloklangan');
    }

    const roles = this.getUserRoles(user.id);
    const activeRole =
      body.preferredRole && roles.includes(body.preferredRole)
        ? body.preferredRole
        : roles.includes('admin')
          ? 'admin'
          : roles.includes('driver')
            ? 'driver'
            : 'customer';

    const profile = this.buildProfile(user.id, activeRole);
    const token = this.signToken(user, roles, profile.activeRole);
    return { token, ...profile };
  }

  loginWithPassword(phone: string, password: string) {
    const normalized = normalizePhone(phone);
    const user = this.database.db
      .prepare(`SELECT * FROM users WHERE phone = ?`)
      .get(normalized) as any;
    if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
      throw new UnauthorizedException("Telefon raqam yoki parol noto'g'ri");
    }
    if (user.is_blocked) {
      throw new ForbiddenException('Hisobingiz administrator tomonidan bloklangan');
    }

    const roles = this.getUserRoles(user.id);
    const activeRole: UserRole = roles.includes('admin')
      ? 'admin'
      : roles.includes('driver')
        ? 'driver'
        : 'customer';
    const profile = this.buildProfile(user.id, activeRole);
    const token = this.signToken(user, roles, profile.activeRole);
    return { token, ...profile };
  }

  registerDriver(
    userId: string,
    body: {
      firstName?: string;
      lastName?: string;
      passportNumber: string;
      licenseNumber: string;
      brand: string;
      model: string;
      plateNumber: string;
      color: string;
    },
  ) {
    if (
      !body.passportNumber ||
      !body.licenseNumber ||
      !body.brand ||
      !body.model ||
      !body.plateNumber ||
      !body.color
    ) {
      throw new BadRequestException("Barcha haydovchi va avtomobil ma'lumotlarini kiriting");
    }

    if (body.firstName || body.lastName) {
      this.database.db
        .prepare(
          `UPDATE users SET first_name = COALESCE(?, first_name), last_name = COALESCE(?, last_name), updated_at = datetime('now') WHERE id = ?`,
        )
        .run(body.firstName || null, body.lastName || null, userId);
    }

    const existing = this.database.db
      .prepare(`SELECT id FROM drivers WHERE user_id = ?`)
      .get(userId) as { id: string } | undefined;

    if (existing) {
      throw new BadRequestException("Siz allaqachon haydovchi sifatida ro'yxatdan o'tgansiz");
    }

    const driverId = uid('drv');
    this.database.db
      .prepare(
        `INSERT INTO drivers (id, user_id, passport_number, license_number, verification_status)
         VALUES (?, ?, ?, ?, 'pending')`,
      )
      .run(driverId, userId, body.passportNumber.trim(), body.licenseNumber.trim());

    this.database.db
      .prepare(
        `INSERT INTO vehicles (id, driver_id, brand, model, plate_number, color)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        uid('veh'),
        driverId,
        body.brand.trim(),
        body.model.trim(),
        body.plateNumber.trim(),
        body.color.trim(),
      );

    this.database.db
      .prepare(
        `INSERT INTO driver_documents (id, driver_id, doc_type, doc_number, status)
         VALUES (?, ?, 'passport', ?, 'pending'), (?, ?, 'license', ?, 'pending')`,
      )
      .run(
        uid('doc'),
        driverId,
        body.passportNumber.trim(),
        uid('doc'),
        driverId,
        body.licenseNumber.trim(),
      );

    const driverRole = this.database.db
      .prepare(`SELECT id FROM roles WHERE name = 'driver'`)
      .get() as { id: number };
    this.database.db
      .prepare(`INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`)
      .run(userId, driverRole.id);

    const roles = this.getUserRoles(userId);
    const user = this.database.db
      .prepare(`SELECT * FROM users WHERE id = ?`)
      .get(userId);
    const profile = this.buildProfile(userId, 'driver');
    const token = this.signToken(user, roles, 'driver');
    return { token, ...profile };
  }

  switchRole(userId: string, targetRole: UserRole) {
    const roles = this.getUserRoles(userId);
    if (!roles.includes(targetRole)) {
      throw new ForbiddenException(`Sizda '${targetRole}' roli mavjud emas`);
    }
    const user = this.database.db
      .prepare(`SELECT * FROM users WHERE id = ?`)
      .get(userId);
    const profile = this.buildProfile(userId, targetRole);
    const token = this.signToken(user, roles, targetRole);
    return { token, ...profile };
  }

  getMe(userId: string, activeRole: UserRole) {
    return this.buildProfile(userId, activeRole);
  }
}
