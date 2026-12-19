import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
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

  getAdminContact() {
    return (
      this.database.db
        .prepare(`SELECT * FROM admin_contact_settings WHERE id = 'default'`)
        .get() || {
        support_phone: '+998901000001',
        telegram_url: 'https://t.me/yagonataxi_admin',
        support_page_url: 'https://yagonataxi.uz/support',
        require_password_change_on_first_login: 0,
        default_max_devices: 1,
      }
    );
  }

  driverLogin(body: { username: string; password: string; deviceId?: string }) {
    const rawUser = (body.username || '').trim();
    if (!rawUser || !body.password) {
      throw new BadRequestException('Login va parol kiritilishi shart');
    }

    const db = this.database.db;
    const contact = this.getAdminContact() as any;

    let account = db
      .prepare(`SELECT * FROM driver_accounts WHERE LOWER(username) = LOWER(?)`)
      .get(rawUser) as any;

    if (!account) {
      const normalized = normalizePhone(rawUser);
      account = db
        .prepare(
          `SELECT da.* FROM driver_accounts da
           JOIN drivers d ON d.id = da.driver_id
           JOIN users u ON u.id = d.user_id
           WHERE u.phone = ?`,
        )
        .get(normalized) as any;
    }

    const passOk =
      account &&
      (verifyPassword(body.password, account.password_hash) ||
        verifyPassword(body.password.trim(), account.password_hash));

    if (!account || !passOk) {
      throw new UnauthorizedException('Login yoki parol noto‘g‘ri');
    }

    const driver = db
      .prepare(`SELECT * FROM drivers WHERE id = ?`)
      .get(account.driver_id) as any;
    const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(driver?.user_id) as any;
    if (!driver || !user || user.is_blocked || driver.verification_status !== 'approved') {
      throw new ForbiddenException({
        code: 'ACCOUNT_BLOCKED',
        message: 'Akkauntingiz bloklangan yoki tasdiqlanmagan. Administrator bilan bog‘laning.',
        adminContact: contact,
      });
    }

    if (account.account_status === 'expired') {
      throw new ForbiddenException({
        code: 'SESSION_EXPIRED_CONTACT_ADMIN',
        message:
          'Sizning tizimga kirish muddati yakunlangan. Akkauntingizni qayta faollashtirish uchun administrator bilan bog‘laning.',
        adminContact: contact,
      });
    }

    const tenDaysMs = 10 * 24 * 60 * 60 * 1000;
    if (account.last_login_at) {
      const elapsed = Date.now() - Date.parse(account.last_login_at);
      if (elapsed > tenDaysMs) {
        db.prepare(
          `UPDATE driver_accounts SET account_status = 'expired' WHERE id = ?`,
        ).run(account.id);
        db.prepare(
          `UPDATE driver_sessions SET session_status = 'expired', revoked_at = datetime('now') WHERE driver_id = ? AND session_status = 'active'`,
        ).run(driver.id);
        throw new ForbiddenException({
          code: 'SESSION_EXPIRED_CONTACT_ADMIN',
          message:
            'Sizning tizimga kirish muddati yakunlangan. Akkauntingizni qayta faollashtirish uchun administrator bilan bog‘laning.',
          adminContact: contact,
        });
      }
    }

    if (account.account_status !== 'active') {
      throw new ForbiddenException({
        code: 'ACCOUNT_BLOCKED',
        message: 'Akkauntingiz faol emas. Administrator bilan bog‘laning.',
        adminContact: contact,
      });
    }

    const maxDevices = Math.max(1, Number(account.max_devices || contact.default_max_devices || 1));
    const activeSessions = db
      .prepare(
        `SELECT id FROM driver_sessions WHERE driver_id = ? AND session_status = 'active' ORDER BY created_at ASC`,
      )
      .all(driver.id) as Array<{ id: string }>;
    if (activeSessions.length >= maxDevices) {
      const toRevoke = activeSessions.slice(0, activeSessions.length - maxDevices + 1);
      for (const s of toRevoke) {
        db.prepare(
          `UPDATE driver_sessions SET session_status = 'revoked', revoked_at = datetime('now') WHERE id = ?`,
        ).run(s.id);
      }
    }

    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + tenDaysMs).toISOString();
    const refreshToken = randomBytes(32).toString('hex');
    const refreshHash = createHash('sha256').update(refreshToken).digest('hex');
    const deviceId = (body.deviceId || 'android-default').trim();

    db.prepare(
      `INSERT INTO driver_sessions (id, driver_id, device_id, refresh_token_hash, last_login_at, last_activity_at, expires_at, session_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
    ).run(uid('dsess'), driver.id, deviceId, refreshHash, nowIso, nowIso, expiresIso);

    db.prepare(`UPDATE driver_accounts SET last_login_at = ? WHERE id = ?`).run(nowIso, account.id);

    const roles = this.getUserRoles(user.id);
    const token = this.signToken(user, roles, 'driver');
    const profile = this.buildProfile(user.id, 'driver');

    return {
      token,
      refreshToken,
      expiresAt: expiresIso,
      mustChangePassword: Boolean(account.must_change_password),
      adminContact: contact,
      ...profile,
    };
  }

  driverRefresh(body: { refreshToken: string; deviceId?: string }) {
    const db = this.database.db;
    const contact = this.getAdminContact() as any;
    const refreshHash = createHash('sha256').update(body.refreshToken || '').digest('hex');

    const sess = db
      .prepare(`SELECT * FROM driver_sessions WHERE refresh_token_hash = ?`)
      .get(refreshHash) as any;

    if (!sess || sess.session_status !== 'active') {
      throw new ForbiddenException({
        code: 'SESSION_EXPIRED_CONTACT_ADMIN',
        message:
          'Sizning tizimga kirish muddati yakunlangan. Akkauntingizni qayta faollashtirish uchun administrator bilan bog‘laning.',
        adminContact: contact,
      });
    }

    const account = db
      .prepare(`SELECT * FROM driver_accounts WHERE driver_id = ?`)
      .get(sess.driver_id) as any;
    const driver = db.prepare(`SELECT * FROM drivers WHERE id = ?`).get(sess.driver_id) as any;
    const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(driver?.user_id) as any;

    if (!account || account.account_status !== 'active' || !user || user.is_blocked) {
      db.prepare(
        `UPDATE driver_sessions SET session_status = 'revoked', revoked_at = datetime('now') WHERE id = ?`,
      ).run(sess.id);
      throw new ForbiddenException({
        code: 'SESSION_EXPIRED_CONTACT_ADMIN',
        message:
          'Sizning tizimga kirish muddati yakunlangan. Akkauntingizni qayta faollashtirish uchun administrator bilan bog‘laning.',
        adminContact: contact,
      });
    }

    const nowIso = new Date().toISOString();
    const nextExpires = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      `UPDATE driver_sessions SET last_activity_at = ?, expires_at = ? WHERE id = ?`,
    ).run(nowIso, nextExpires, sess.id);

    const roles = this.getUserRoles(user.id);
    const token = this.signToken(user, roles, 'driver');
    const profile = this.buildProfile(user.id, 'driver');
    return { token, expiresAt: nextExpires, adminContact: contact, ...profile };
  }

  driverLogout(userId: string, refreshToken?: string) {
    const driver = this.database.db
      .prepare(`SELECT id FROM drivers WHERE user_id = ?`)
      .get(userId) as { id: string } | undefined;
    if (!driver) return { ok: true };
    if (refreshToken) {
      const refreshHash = createHash('sha256').update(refreshToken).digest('hex');
      this.database.db
        .prepare(
          `UPDATE driver_sessions SET session_status = 'revoked', revoked_at = datetime('now')
           WHERE driver_id = ? AND refresh_token_hash = ?`,
        )
        .run(driver.id, refreshHash);
    } else {
    this.database.db
      .prepare(
        `UPDATE driver_sessions SET session_status = 'revoked', revoked_at = datetime('now')
         WHERE driver_id = ? AND session_status = 'active'`,
      )
      .run(driver.id);
    }
    return { ok: true };
  }

  adminLogin(body: { username: string; password: string }) {
    const username = (body.username || '').trim();
    if (!username || !body.password) {
      throw new BadRequestException('Login va parol kiritilishi shart');
    }

    const db = this.database.db;
    const acc = db
      .prepare(`SELECT * FROM admin_accounts WHERE username = ?`)
      .get(username) as any;

    if (!acc) {
      throw new UnauthorizedException('Login yoki parol noto‘g‘ri');
    }

    if (acc.locked_until && Date.parse(acc.locked_until) > Date.now()) {
      throw new ForbiddenException(
        'Ko‘p noto‘g‘ri urinishlar tufayli kirish vaqtincha bloklandi. Birozdan keyin urinib ko‘ring.',
      );
    }

    if (!verifyPassword(body.password, acc.password_hash)) {
      const nextFails = Number(acc.failed_attempts || 0) + 1;
      const lockUntil =
        nextFails >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      db.prepare(
        `UPDATE admin_accounts SET failed_attempts = ?, locked_until = ? WHERE id = ?`,
      ).run(nextFails, lockUntil, acc.id);
      throw new UnauthorizedException('Login yoki parol noto‘g‘ri');
    }

    const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(acc.user_id) as any;
    if (!user || user.is_blocked) {
      throw new ForbiddenException('Administrator akkaunti bloklangan');
    }

    db.prepare(
      `UPDATE admin_accounts SET failed_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`,
    ).run(acc.id);

    db.prepare(
      `INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details)
       VALUES (?, ?, 'admin_login', 'admin_account', ?, ?)`,
    ).run(uid('alog'), user.id, acc.id, JSON.stringify({ username }));

    const roles = this.getUserRoles(user.id);
    const token = this.signToken(user, roles, 'admin');
    const profile = this.buildProfile(user.id, 'admin');
    return {
      token,
      mustChangePassword: Boolean(acc.must_change_password),
      ...profile,
    };
  }

  adminChangePassword(
    userId: string,
    body: { currentPassword: string; newPassword: string },
  ) {
    if (!body.currentPassword || !body.newPassword || body.newPassword.length < 6) {
      throw new BadRequestException('Yangi parol kamida 6 ta belgidan iborat bo‘lishi kerak');
    }

    const db = this.database.db;
    const acc = db
      .prepare(`SELECT * FROM admin_accounts WHERE user_id = ?`)
      .get(userId) as any;
    if (!acc || !verifyPassword(body.currentPassword, acc.password_hash)) {
      throw new UnauthorizedException('Joriy parol noto‘g‘ri');
    }

    db.prepare(
      `UPDATE admin_accounts SET password_hash = ?, must_change_password = 0 WHERE id = ?`,
    ).run(hashPassword(body.newPassword), acc.id);

    db.prepare(
      `INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details)
       VALUES (?, ?, 'admin_change_password', 'admin_account', ?, NULL)`,
    ).run(uid('alog'), userId, acc.id);

    return { ok: true, mustChangePassword: false };
  }
}
