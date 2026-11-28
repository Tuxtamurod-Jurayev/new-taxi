import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService, uid } from '../database/database.service';
import { TaxiGateway } from '../realtime/taxi.gateway';

export const INSUFFICIENT_BALANCE_MSG =
  'Hisobingizda mablag‘ yetarli emas. Hisobingizni to‘ldirish uchun taxi park administratoriga murojaat qiling.';

@Injectable()
export class FinanceService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(TaxiGateway) private readonly gateway: TaxiGateway,
  ) {}

  getSettings() {
    let settings = this.database.db
      .prepare(`SELECT * FROM commission_settings WHERE id = 'default'`)
      .get() as any;
    if (!settings) {
      this.database.db
        .prepare(
          `INSERT OR IGNORE INTO commission_settings (id, commission_percentage, minimum_balance, topup_limit)
           VALUES ('default', 10, 5000, 5000000)`,
        )
        .run();
      settings = this.database.db
        .prepare(`SELECT * FROM commission_settings WHERE id = 'default'`)
        .get();
    }
    return settings;
  }

  ensureWallet(driverId: string) {
    let wallet = this.database.db
      .prepare(`SELECT * FROM driver_wallets WHERE driver_id = ?`)
      .get(driverId) as any;
    if (!wallet) {
      const id = uid('wal');
      this.database.db
        .prepare(
          `INSERT INTO driver_wallets (id, driver_id, balance, reserved_balance, currency, status)
           VALUES (?, ?, 0, 0, 'UZS', 'active')`,
        )
        .run(id, driverId);
      wallet = this.database.db
        .prepare(`SELECT * FROM driver_wallets WHERE id = ?`)
        .get(id);
    }
    return wallet;
  }

  canDriverAcceptOrders(driverId: string): {
    allowed: boolean;
    availableBalance: number;
    minimumBalance: number;
  } {
    const wallet = this.ensureWallet(driverId);
    const settings = this.getSettings();
    const availableBalance = Number(wallet.balance) - Number(wallet.reserved_balance);
    const minimumBalance = Number(settings.minimum_balance);
    return {
      allowed: wallet.status === 'active' && availableBalance >= minimumBalance,
      availableBalance,
      minimumBalance,
    };
  }

  getWalletSummaryByUserId(userId: string) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE user_id = ?`)
      .get(userId) as any;
    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');
    return this.getWalletSummary(driver.id);
  }

  getWalletSummary(driverId: string) {
    const driver = this.database.db
      .prepare(`SELECT * FROM drivers WHERE id = ?`)
      .get(driverId) as any;
    if (!driver) throw new NotFoundException('Haydovchi topilmadi');

    const wallet = this.ensureWallet(driverId);
    const settings = this.getSettings();
    const availableBalance = Number(wallet.balance) - Number(wallet.reserved_balance);
    const minimumBalance = Number(settings.minimum_balance);

    const agg = this.database.db
      .prepare(
        `SELECT COALESCE(SUM(order_amount), 0) as total_order_amount,
                COALESCE(SUM(commission_amount), 0) as total_commission_paid,
                COALESCE(SUM(driver_amount), 0) as total_driver_net,
                COUNT(*) as settled_orders
         FROM order_commissions WHERE driver_id = ?`,
      )
      .get(driverId) as any;

    const todayCommission = (
      this.database.db
        .prepare(
          `SELECT COALESCE(SUM(commission_amount), 0) as s
           FROM order_commissions WHERE driver_id = ? AND date(created_at) = date('now')`,
        )
        .get(driverId) as { s: number }
    ).s;

    const monthlyCommission = (
      this.database.db
        .prepare(
          `SELECT COALESCE(SUM(commission_amount), 0) as s
           FROM order_commissions WHERE driver_id = ? AND created_at >= datetime('now', '-30 days')`,
        )
        .get(driverId) as { s: number }
    ).s;

    const totalCompensation = (
      this.database.db
        .prepare(
          `SELECT COALESCE(SUM(compensation_amount), 0) as s
           FROM driver_compensations WHERE driver_id = ? AND status = 'settled'`,
        )
        .get(driverId) as { s: number }
    ).s;

    const transactions = this.database.db
      .prepare(
        `SELECT * FROM driver_transactions WHERE driver_id = ? ORDER BY created_at DESC LIMIT 50`,
      )
      .all(driverId);

    const canAccept = wallet.status === 'active' && availableBalance >= minimumBalance;
    const lowBalanceWarning = canAccept && availableBalance < minimumBalance * 1.5;

    return {
      wallet: {
        ...wallet,
        available_balance: availableBalance,
        debt_amount: wallet.balance < 0 ? Math.abs(wallet.balance) : 0,
      },
      settings,
      can_accept_orders: canAccept,
      low_balance_warning: lowBalanceWarning,
      stats: {
        total_earned: driver.total_earnings,
        daily_earnings: driver.daily_earnings,
        total_trips: driver.total_trips,
        total_commission_paid: Number(agg?.total_commission_paid || 0),
        today_commission: Number(todayCommission || 0),
        monthly_commission: Number(monthlyCommission || 0),
        total_driver_net: Number(agg?.total_driver_net || 0),
        total_compensation: Number(totalCompensation || 0),
      },
      transactions,
    };
  }

  private emitWalletToDriver(driverId: string) {
    const driver = this.database.db
      .prepare(`SELECT user_id FROM drivers WHERE id = ?`)
      .get(driverId) as { user_id: string } | undefined;
    if (driver) {
      this.gateway.emitWalletUpdated(driver.user_id, this.getWalletSummary(driverId));
    }
  }

  /**
   * Reserves estimated commission when a driver accepts an order.
   * Should be called inside an active transaction or standalone atomic block.
   */
  reserveForOrder(driverId: string, orderId: string, estimatedPrice: number, inTx = false) {
    const db = this.database.db;
    if (!inTx) db.exec('BEGIN IMMEDIATE;');
    try {
      const check = this.canDriverAcceptOrders(driverId);
      if (!check.allowed) {
        throw new ForbiddenException(INSUFFICIENT_BALANCE_MSG);
      }

      const existing = db
        .prepare(`SELECT id FROM wallet_reservations WHERE order_id = ?`)
        .get(orderId);
      if (existing) {
        if (!inTx) db.exec('COMMIT;');
        return;
      }

      const settings = this.getSettings();
      const pct = Number(settings.commission_percentage || 10);
      const reservedAmount = Math.round((estimatedPrice * pct) / 100);

      db.prepare(
        `INSERT INTO wallet_reservations (id, driver_id, order_id, reserved_amount, status)
         VALUES (?, ?, ?, ?, 'reserved')`,
      ).run(uid('res'), driverId, orderId, reservedAmount);

      db.prepare(
        `UPDATE driver_wallets
         SET reserved_balance = reserved_balance + ?, updated_at = datetime('now')
         WHERE driver_id = ?`,
      ).run(reservedAmount, driverId);

      if (!inTx) db.exec('COMMIT;');
    } catch (err) {
      if (!inTx) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // ignore
        }
      }
      throw err;
    }
    this.emitWalletToDriver(driverId);
  }

  /**
   * Releases any active commission reservation when an order is cancelled.
   */
  releaseReservation(orderId: string) {
    const db = this.database.db;
    let driverId: string | null = null;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const resv = db
        .prepare(
          `SELECT * FROM wallet_reservations WHERE order_id = ? AND status = 'reserved'`,
        )
        .get(orderId) as any;
      if (resv) {
        driverId = resv.driver_id;
        db.prepare(`UPDATE wallet_reservations SET status = 'released' WHERE id = ?`).run(
          resv.id,
        );
        db.prepare(
          `UPDATE driver_wallets
           SET reserved_balance = MAX(0, reserved_balance - ?), updated_at = datetime('now')
           WHERE driver_id = ?`,
        ).run(resv.reserved_amount, resv.driver_id);
      }
      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }
    if (driverId) this.emitWalletToDriver(driverId);
  }

  /**
   * Settles 10% (or admin-configured %) commission when an order completes.
   * Strictly idempotent: never deducts commission twice for the same order_id.
   */
  settleOrderCommission(orderId: string, driverId: string, finalOrderAmount: number) {
    const db = this.database.db;
    db.exec('BEGIN IMMEDIATE;');
    let commissionRow: any = null;
    try {
      const existing = db
        .prepare(`SELECT * FROM order_commissions WHERE order_id = ?`)
        .get(orderId) as any;
      if (existing) {
        db.exec('COMMIT;');
        return existing;
      }

      const wallet = this.ensureWallet(driverId);
      const settings = this.getSettings();
      const pct = Number(settings.commission_percentage || 10);
      const commissionAmount = Math.round((finalOrderAmount * pct) / 100);
      const driverAmount = finalOrderAmount - commissionAmount;

      // Release reservation if present
      const resv = db
        .prepare(
          `SELECT * FROM wallet_reservations WHERE order_id = ? AND status = 'reserved'`,
        )
        .get(orderId) as any;
      if (resv) {
        db.prepare(`UPDATE wallet_reservations SET status = 'settled' WHERE id = ?`).run(
          resv.id,
        );
        db.prepare(
          `UPDATE driver_wallets
           SET reserved_balance = MAX(0, reserved_balance - ?)
           WHERE driver_id = ?`,
        ).run(resv.reserved_amount, driverId);
      }

      const freshWallet = db
        .prepare(`SELECT * FROM driver_wallets WHERE driver_id = ?`)
        .get(driverId) as any;
      const balanceBefore = Number(freshWallet.balance);
      const balanceAfter = balanceBefore - commissionAmount;

      db.prepare(
        `UPDATE driver_wallets SET balance = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(balanceAfter, wallet.id);

      const commId = uid('comm');
      db.prepare(
        `INSERT INTO order_commissions (id, order_id, driver_id, order_amount, commission_percentage, commission_amount, driver_amount, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'settled')`,
      ).run(
        commId,
        orderId,
        driverId,
        finalOrderAmount,
        pct,
        commissionAmount,
        driverAmount,
      );

      db.prepare(
        `INSERT INTO driver_transactions (id, driver_id, wallet_id, order_id, transaction_type, amount, balance_before, balance_after, reference_id, description, status)
         VALUES (?, ?, ?, ?, 'commission_deduct', ?, ?, ?, ?, ?, 'completed')`,
      ).run(
        uid('tx'),
        driverId,
        wallet.id,
        orderId,
        -commissionAmount,
        balanceBefore,
        balanceAfter,
        commId,
        `Buyurtma #${orderId} (${pct}% komissiya)`,
      );

      commissionRow = db
        .prepare(`SELECT * FROM order_commissions WHERE id = ?`)
        .get(commId);
      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    this.emitWalletToDriver(driverId);
    return commissionRow;
  }

  /**
   * Initiates a driver balance top-up via Payme / Click / Uzum.
   */
  initiateTopup(
    userId: string,
    amount: number,
    provider: 'payme' | 'click' | 'uzum',
  ) {
    const driver = this.database.db
      .prepare(`SELECT id FROM drivers WHERE user_id = ?`)
      .get(userId) as { id: string } | undefined;
    if (!driver) throw new ForbiddenException('Haydovchi profili topilmadi');

    const settings = this.getSettings();
    const cleanAmount = Math.round(Number(amount));
    if (!Number.isFinite(cleanAmount) || cleanAmount < 1000) {
      throw new BadRequestException("Minimal to'ldirish summasi 1 000 so'm");
    }
    if (cleanAmount > Number(settings.topup_limit || 5000000)) {
      throw new BadRequestException(
        `Maksimal to'ldirish limiti: ${settings.topup_limit} so'm`,
      );
    }

    const id = uid('top');
    this.database.db
      .prepare(
        `INSERT INTO wallet_topups (id, driver_id, amount, provider, status)
         VALUES (?, ?, ?, ?, 'pending')`,
      )
      .run(id, driver.id, cleanAmount, provider);

    return this.database.db.prepare(`SELECT * FROM wallet_topups WHERE id = ?`).get(id);
  }

  /**
   * Confirms a top-up payment from provider callback (strictly idempotent on providerTransactionId).
   */
  confirmTopupCallback(
    topupId: string,
    providerTransactionId: string,
    status: 'confirmed' | 'failed' = 'confirmed',
  ) {
    if (!providerTransactionId?.trim()) {
      throw new BadRequestException('provider_transaction_id talab qilinadi');
    }

    const db = this.database.db;
    let driverId: string | null = null;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const topup = db
        .prepare(`SELECT * FROM wallet_topups WHERE id = ?`)
        .get(topupId) as any;
      if (!topup) throw new NotFoundException("To'ldirish so'rovi topilmadi");

      if (topup.status === 'confirmed') {
        db.exec('COMMIT;');
        return this.getWalletSummary(topup.driver_id);
      }

      const dupProviderTx = db
        .prepare(`SELECT id FROM wallet_topups WHERE provider_transaction_id = ?`)
        .get(providerTransactionId.trim());
      if (dupProviderTx) {
        throw new ConflictException('Bu provider_transaction_id allaqachon ishlatilgan');
      }

      driverId = topup.driver_id;

      if (status === 'failed') {
        db.prepare(
          `UPDATE wallet_topups SET status = 'failed', provider_transaction_id = ? WHERE id = ?`,
        ).run(providerTransactionId.trim(), topupId);
        db.exec('COMMIT;');
        return this.getWalletSummary(topup.driver_id);
      }

      const wallet = this.ensureWallet(topup.driver_id);
      const balanceBefore = Number(wallet.balance);
      const balanceAfter = balanceBefore + Number(topup.amount);

      db.prepare(
        `UPDATE wallet_topups SET status = 'confirmed', provider_transaction_id = ? WHERE id = ?`,
      ).run(providerTransactionId.trim(), topupId);

      db.prepare(
        `UPDATE driver_wallets SET balance = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(balanceAfter, wallet.id);

      db.prepare(
        `INSERT INTO driver_transactions (id, driver_id, wallet_id, transaction_type, amount, balance_before, balance_after, reference_id, description, status)
         VALUES (?, ?, ?, 'topup', ?, ?, ?, ?, ?, 'completed')`,
      ).run(
        uid('tx'),
        topup.driver_id,
        wallet.id,
        topup.amount,
        balanceBefore,
        balanceAfter,
        providerTransactionId.trim(),
        `Hisob to'ldirildi (${topup.provider.toUpperCase()})`,
      );

      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    if (driverId) this.emitWalletToDriver(driverId);
    return this.getWalletSummary(driverId!);
  }

  /**
   * Admin manual credit/debit adjustment with mandatory reason & audit log.
   */
  adminAdjustBalance(
    adminId: string,
    driverId: string,
    amount: number,
    type: 'admin_credit' | 'admin_debit' | 'refund',
    reason: string,
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException('Balans o‘zgartirish sababini kiriting');
    }
    const cleanAmt = Math.round(Math.abs(Number(amount)));
    if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) {
      throw new BadRequestException("Summa musbat bo'lishi kerak");
    }

    const db = this.database.db;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const wallet = this.ensureWallet(driverId);
      const signed = type === 'admin_debit' ? -cleanAmt : cleanAmt;
      const balanceBefore = Number(wallet.balance);
      const balanceAfter = balanceBefore + signed;

      db.prepare(
        `UPDATE driver_wallets SET balance = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(balanceAfter, wallet.id);

      db.prepare(
        `INSERT INTO driver_transactions (id, driver_id, wallet_id, transaction_type, amount, balance_before, balance_after, reference_id, description, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed')`,
      ).run(
        uid('tx'),
        driverId,
        wallet.id,
        type,
        signed,
        balanceBefore,
        balanceAfter,
        adminId,
        reason.trim(),
      );

      db.prepare(
        `INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details)
         VALUES (?, ?, ?, 'driver_wallet', ?, ?)`,
      ).run(
        uid('alog'),
        adminId,
        type,
        driverId,
        JSON.stringify({ amount: signed, reason: reason.trim(), balanceBefore, balanceAfter }),
      );

      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    this.emitWalletToDriver(driverId);
    return this.getWalletSummary(driverId);
  }

  updateCommissionSettings(
    adminId: string,
    body: {
      commission_percentage: number;
      minimum_balance: number;
      topup_limit: number;
    },
  ) {
    if (body.commission_percentage < 0 || body.commission_percentage > 50) {
      throw new BadRequestException("Komissiya foizi 0% dan 50% gacha bo'lishi kerak");
    }
    this.database.db
      .prepare(
        `UPDATE commission_settings
         SET commission_percentage = ?, minimum_balance = ?, topup_limit = ?, effective_from = datetime('now'), updated_by = ?
         WHERE id = 'default'`,
      )
      .run(
        Number(body.commission_percentage),
        Math.round(Number(body.minimum_balance)),
        Math.round(Number(body.topup_limit || 5000000)),
        adminId,
      );

    this.database.db
      .prepare(
        `INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details)
         VALUES (?, ?, 'update_commission_settings', 'commission_settings', 'default', ?)`,
      )
      .run(uid('alog'), adminId, JSON.stringify(body));

    return this.getSettings();
  }

  getAdminFinanceDashboard() {
    const db = this.database.db;
    const settings = this.getSettings();
    const minBal = Number(settings.minimum_balance);

    const totalDriversBalance = (
      db.prepare(`SELECT COALESCE(SUM(balance), 0) as s FROM driver_wallets`).get() as { s: number }
    ).s;
    const totalCommission = (
      db.prepare(`SELECT COALESCE(SUM(commission_amount), 0) as s FROM order_commissions`).get() as {
        s: number;
      }
    ).s;
    const todayCommission = (
      db
        .prepare(
          `SELECT COALESCE(SUM(commission_amount), 0) as s FROM order_commissions WHERE date(created_at) = date('now')`,
        )
        .get() as { s: number }
    ).s;
    const weeklyCommission = (
      db
        .prepare(
          `SELECT COALESCE(SUM(commission_amount), 0) as s FROM order_commissions WHERE created_at >= datetime('now', '-7 days')`,
        )
        .get() as { s: number }
    ).s;
    const monthlyCommission = (
      db
        .prepare(
          `SELECT COALESCE(SUM(commission_amount), 0) as s FROM order_commissions WHERE created_at >= datetime('now', '-30 days')`,
        )
        .get() as { s: number }
    ).s;

    const wallets = db
      .prepare(
        `SELECT d.id as driver_id, u.first_name, u.last_name, u.phone, d.service_type,
                COALESCE(w.balance, 0) as balance, COALESCE(w.reserved_balance, 0) as reserved_balance,
                COALESCE(w.status, 'active') as wallet_status,
                (SELECT COALESCE(SUM(oc.commission_amount), 0) FROM order_commissions oc WHERE oc.driver_id = d.id) as total_commission_paid
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         LEFT JOIN driver_wallets w ON w.driver_id = d.id
         ORDER BY balance ASC`,
      )
      .all() as any[];

    const sufficientCount = wallets.filter(
      (w) => Number(w.balance) - Number(w.reserved_balance) >= minBal,
    ).length;
    const insufficientCount = wallets.length - sufficientCount;
    const debtorCount = wallets.filter((w) => Number(w.balance) < 0).length;

    const totalTopups = (
      db
        .prepare(`SELECT COALESCE(SUM(amount), 0) as s FROM wallet_topups WHERE status = 'confirmed'`)
        .get() as { s: number }
    ).s;
    const totalRefunds = (
      db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) as s FROM driver_transactions WHERE transaction_type = 'refund'`,
        )
        .get() as { s: number }
    ).s;

    const transactions = db
      .prepare(
        `SELECT dt.*, u.first_name, u.last_name, u.phone
         FROM driver_transactions dt
         JOIN drivers d ON d.id = dt.driver_id
         JOIN users u ON u.id = d.user_id
         ORDER BY dt.created_at DESC LIMIT 80`,
      )
      .all();

    return {
      settings,
      kpis: {
        totalDriversBalance,
        totalCommission,
        todayCommission,
        weeklyCommission,
        monthlyCommission,
        sufficientCount,
        insufficientCount,
        debtorCount,
        totalTopups,
        totalRefunds,
      },
      wallets,
      transactions,
    };
  }

  getCustomerUnpaidDebtTotal(customerId: string): number {
    const row = this.database.db
      .prepare(
        `SELECT COALESCE(SUM(remaining_amount), 0) as total
         FROM customer_debts
         WHERE customer_id = ? AND status IN ('unpaid', 'partially_paid') AND remaining_amount > 0`,
      )
      .get(customerId) as { total: number } | undefined;
    return Number(row?.total || 0);
  }

  getCustomerDebtsByUserId(userId: string) {
    const customer = this.database.db
      .prepare(`SELECT id FROM customers WHERE user_id = ?`)
      .get(userId) as { id: string } | undefined;
    if (!customer) {
      return { total_unpaid: 0, debts: [], transactions: [] };
    }

    const debts = this.database.db
      .prepare(
        `SELECT cd.*, o.pickup_address, o.dropoff_address, o.created_at as order_created_at
         FROM customer_debts cd
         LEFT JOIN orders o ON o.id = cd.order_id
         WHERE cd.customer_id = ?
         ORDER BY cd.created_at DESC`,
      )
      .all(customer.id) as any[];

    const transactions = this.database.db
      .prepare(
        `SELECT * FROM debt_transactions WHERE customer_id = ? ORDER BY created_at DESC LIMIT 30`,
      )
      .all(customer.id);

    const totalUnpaid = this.getCustomerUnpaidDebtTotal(customer.id);
    return {
      total_unpaid: totalUnpaid,
      debts,
      transactions,
    };
  }

  recordWaitingCancellationDebt(params: {
    orderId: string;
    customerId: string;
    driverId: string;
    billableWaitSeconds: number;
    ratePerMin: number;
    amount: number;
    reason: string;
  }) {
    if (params.amount <= 0) return null;
    const db = this.database.db;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const existing = db
        .prepare(`SELECT * FROM customer_debts WHERE order_id = ?`)
        .get(params.orderId) as any;
      if (existing) {
        db.exec('COMMIT;');
        return existing;
      }

      const debtId = uid('cdebt');
      db.prepare(
        `INSERT INTO customer_debts (id, customer_id, order_id, original_amount, paid_amount, remaining_amount, debt_reason, status)
         VALUES (?, ?, ?, ?, 0, ?, ?, 'unpaid')`,
      ).run(
        debtId,
        params.customerId,
        params.orderId,
        params.amount,
        params.amount,
        params.reason,
      );

      db.prepare(
        `INSERT OR IGNORE INTO driver_compensations (id, driver_id, customer_id, order_id, compensation_amount, status)
         VALUES (?, ?, ?, ?, ?, 'pending')`,
      ).run(
        uid('dcomp'),
        params.driverId,
        params.customerId,
        params.orderId,
        params.amount,
      );

      db.exec('COMMIT;');
      return db.prepare(`SELECT * FROM customer_debts WHERE id = ?`).get(debtId);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  payCustomerDebtsByUserId(
    userId: string,
    body?: { debtId?: string; paymentMethod?: string },
  ) {
    const db = this.database.db;
    const customer = db
      .prepare(`SELECT id FROM customers WHERE user_id = ?`)
      .get(userId) as { id: string } | undefined;
    if (!customer) throw new NotFoundException('Mijoz profili topilmadi');

    db.exec('BEGIN IMMEDIATE;');
    const affectedDriverIds = new Set<string>();
    let paidTotal = 0;
    try {
      const debts = body?.debtId
        ? (db
            .prepare(
              `SELECT * FROM customer_debts
               WHERE id = ? AND customer_id = ? AND status IN ('unpaid', 'partially_paid') AND remaining_amount > 0`,
            )
            .all(body.debtId, customer.id) as any[])
        : (db
            .prepare(
              `SELECT * FROM customer_debts
               WHERE customer_id = ? AND status IN ('unpaid', 'partially_paid') AND remaining_amount > 0`,
            )
            .all(customer.id) as any[]);

      if (!debts.length) {
        throw new BadRequestException("To‘lash uchun ochiq qarz topilmadi");
      }

      const method = body?.paymentMethod || 'card';
      for (const debt of debts) {
        const payAmount = Number(debt.remaining_amount);
        paidTotal += payAmount;

        db.prepare(
          `UPDATE customer_debts
           SET paid_amount = paid_amount + ?, remaining_amount = 0, status = 'paid', paid_at = datetime('now')
           WHERE id = ?`,
        ).run(payAmount, debt.id);

        db.prepare(
          `INSERT INTO debt_transactions (id, customer_id, debt_id, order_id, transaction_type, amount, payment_reference, status)
           VALUES (?, ?, ?, ?, 'payment', ?, ?, 'completed')`,
        ).run(
          uid('dtx'),
          customer.id,
          debt.id,
          debt.order_id,
          payAmount,
          `${method}_${Date.now()}`,
        );

        const comp = db
          .prepare(
            `SELECT * FROM driver_compensations WHERE order_id = ? AND status = 'pending'`,
          )
          .get(debt.order_id) as any;

        if (comp && Number(comp.compensation_amount) > 0) {
          const wallet = this.ensureWallet(comp.driver_id);
          const before = Number(wallet.balance);
          const after = before + Number(comp.compensation_amount);

          db.prepare(
            `UPDATE driver_wallets SET balance = ?, updated_at = datetime('now') WHERE id = ?`,
          ).run(after, wallet.id);

          db.prepare(
            `INSERT INTO driver_transactions (id, wallet_id, driver_id, order_id, transaction_type, amount, balance_before, balance_after, description, status)
             VALUES (?, ?, ?, ?, 'compensation', ?, ?, ?, ?, 'completed')`,
          ).run(
            uid('tx'),
            wallet.id,
            comp.driver_id,
            comp.order_id,
            Number(comp.compensation_amount),
            before,
            after,
            `Mijoz bekor qilgan kutish kompensatsiyasi (${comp.order_id})`,
          );

          db.prepare(
            `UPDATE driver_compensations SET status = 'settled', settled_at = datetime('now') WHERE id = ?`,
          ).run(comp.id);

          affectedDriverIds.add(comp.driver_id);
        }
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    for (const driverId of affectedDriverIds) {
      this.emitWalletToDriver(driverId);
    }

    return {
      paid_total: paidTotal,
      ...this.getCustomerDebtsByUserId(userId),
    };
  }

  getAdminDebtsDashboard() {
    const db = this.database.db;
    const debts = db
      .prepare(
        `SELECT cd.*,
                cu.first_name as customer_first_name, cu.last_name as customer_last_name, cu.phone as customer_phone,
                du.first_name as driver_first_name, du.last_name as driver_last_name,
                ws.billable_wait_seconds, ws.wait_rate_per_min as rate_per_min
         FROM customer_debts cd
         JOIN customers c ON c.id = cd.customer_id
         JOIN users cu ON cu.id = c.user_id
         LEFT JOIN driver_compensations dc ON dc.order_id = cd.order_id
         LEFT JOIN drivers d ON d.id = dc.driver_id
         LEFT JOIN users du ON du.id = d.user_id
         LEFT JOIN waiting_sessions ws ON ws.order_id = cd.order_id
         ORDER BY cd.created_at DESC LIMIT 100`,
      )
      .all() as any[];

    const compensations = db
      .prepare(
        `SELECT dc.*,
                du.first_name as driver_first_name, du.last_name as driver_last_name,
                cu.first_name as customer_first_name, cu.last_name as customer_last_name
         FROM driver_compensations dc
         JOIN drivers d ON d.id = dc.driver_id
         JOIN users du ON du.id = d.user_id
         JOIN customers c ON c.id = dc.customer_id
         JOIN users cu ON cu.id = c.user_id
         ORDER BY dc.created_at DESC LIMIT 100`,
      )
      .all() as any[];

    const totalUnpaid = (
      db
        .prepare(
          `SELECT COALESCE(SUM(remaining_amount), 0) as s FROM customer_debts WHERE status IN ('unpaid', 'partially_paid')`,
        )
        .get() as { s: number }
    ).s;
    const totalPaid = (
      db
        .prepare(`SELECT COALESCE(SUM(paid_amount), 0) as s FROM customer_debts`)
        .get() as { s: number }
    ).s;
    const totalSettledComp = (
      db
        .prepare(`SELECT COALESCE(SUM(compensation_amount), 0) as s FROM driver_compensations WHERE status = 'settled'`)
        .get() as { s: number }
    ).s;

    return {
      kpis: {
        totalUnpaid,
        totalPaid,
        totalSettledComp,
      },
      debts,
      compensations,
    };
  }

  adminAdjustDebt(
    adminUserId: string,
    debtId: string,
    body: { action: 'waive' | 'adjust'; newAmount?: number; reason: string },
  ) {
    if (!body?.reason || !body.reason.trim()) {
      throw new BadRequestException('Sabab kiritilishi shart');
    }

    const db = this.database.db;
    const debt = db.prepare(`SELECT * FROM customer_debts WHERE id = ?`).get(debtId) as any;
    if (!debt) throw new NotFoundException('Qarz yozuvi topilmadi');
    if (debt.status === 'paid') {
      throw new BadRequestException("Allaqachon to‘langan qarzni o‘zgartirib bo‘lmaydi");
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      if (body.action === 'waive') {
        db.prepare(
          `UPDATE customer_debts
           SET remaining_amount = 0, status = 'waived'
           WHERE id = ?`,
        ).run(debtId);
        db.prepare(
          `UPDATE driver_compensations SET status = 'cancelled' WHERE order_id = ? AND status = 'pending'`,
        ).run(debt.order_id);
      } else {
        const nextRemaining = Math.max(0, Math.round(Number(body.newAmount ?? 0)));
        const nextStatus = nextRemaining === 0 ? 'waived' : 'unpaid';
        db.prepare(
          `UPDATE customer_debts
           SET remaining_amount = ?, original_amount = paid_amount + ?, status = ?
           WHERE id = ?`,
        ).run(nextRemaining, nextRemaining, nextStatus, debtId);
        db.prepare(
          `UPDATE driver_compensations SET compensation_amount = ?, status = ? WHERE order_id = ? AND status = 'pending'`,
        ).run(nextRemaining, nextRemaining === 0 ? 'cancelled' : 'pending', debt.order_id);
      }

      db.prepare(
        `INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details)
         VALUES (?, ?, ?, 'customer_debt', ?, ?)`,
      ).run(
        uid('alog'),
        adminUserId,
        body.action === 'waive' ? 'waive_customer_debt' : 'adjust_customer_debt',
        debtId,
        body.reason.trim(),
      );

      db.exec('COMMIT;');
      return db.prepare(`SELECT * FROM customer_debts WHERE id = ?`).get(debtId);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}
