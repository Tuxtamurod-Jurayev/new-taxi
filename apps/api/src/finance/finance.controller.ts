import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { AuthGuard, JwtPayload, Roles, RolesGuard } from '../common/auth.guard';
import { DatabaseService } from '../database/database.service';
import { FinanceService } from './finance.service';

@Controller('api/finance')
@UseGuards(AuthGuard, RolesGuard)
export class FinanceController {
  constructor(
    @Inject(FinanceService) private readonly financeService: FinanceService,
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  @Roles('driver')
  @Get('wallet')
  getMyWallet(@Req() req: { user: JwtPayload }) {
    return this.financeService.getWalletSummaryByUserId(req.user.sub);
  }

  @Roles('driver')
  @Post('topup/initiate')
  initiateTopup() {
    throw new ForbiddenException(
      'Hisobni to‘ldirish faqat administrator tomonidan amalga oshiriladi',
    );
  }

  @Post('topup/callback')
  confirmTopupCallback() {
    throw new ForbiddenException(
      'Hisobni to‘ldirish faqat administrator tomonidan amalga oshiriladi',
    );
  }

  @Roles('customer')
  @Get('customer/debts')
  getCustomerDebts(@Req() req: { user: JwtPayload }) {
    return this.financeService.getCustomerDebtsByUserId(req.user.sub);
  }

  @Roles('customer')
  @Post('customer/debts/pay')
  payCustomerDebts(
    @Req() req: { user: JwtPayload },
    @Body() body: { debtId?: string; paymentMethod?: string },
  ) {
    return this.financeService.payCustomerDebtsByUserId(req.user.sub, body);
  }

  @Roles('admin')
  @Get('admin/debts')
  getAdminDebts() {
    return this.financeService.getAdminDebtsDashboard();
  }

  @Roles('admin')
  @Post('admin/debts/:debtId/adjust')
  adjustCustomerDebt(
    @Param('debtId') debtId: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { action: 'waive' | 'adjust'; newAmount?: number; reason: string },
  ) {
    return this.financeService.adminAdjustDebt(req.user.sub, debtId, body);
  }

  @Roles('admin')
  @Get('admin/dashboard')
  getAdminDashboard() {
    return this.financeService.getAdminFinanceDashboard();
  }

  @Roles('admin')
  @Put('admin/settings')
  updateSettings(
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      commission_percentage: number;
      minimum_balance: number;
      topup_limit: number;
    },
  ) {
    return this.financeService.updateCommissionSettings(req.user.sub, body);
  }

  @Roles('admin')
  @Post('admin/drivers/:driverId/adjust')
  adjustDriverBalance(
    @Param('driverId') driverId: string,
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      amount: number;
      type: 'admin_credit' | 'admin_debit' | 'refund';
      reason: string;
    },
  ) {
    return this.financeService.adminAdjustBalance(
      req.user.sub,
      driverId,
      body.amount,
      body.type,
      body.reason,
    );
  }

  @Roles('admin')
  @Get('admin/export')
  exportTransactions(@Res() res: Response) {
    const rows = this.database.db
      .prepare(
        `SELECT dt.id, dt.driver_id, u.first_name, u.last_name, dt.order_id,
                dt.transaction_type, dt.amount, dt.balance_before, dt.balance_after,
                dt.description, dt.status, dt.created_at
         FROM driver_transactions dt
         JOIN drivers d ON d.id = dt.driver_id
         JOIN users u ON u.id = d.user_id
         ORDER BY dt.created_at DESC`,
      )
      .all() as any[];

    const header =
      'ID,Driver_ID,Driver_Name,Order_ID,Type,Amount_UZS,Balance_Before,Balance_After,Description,Status,Created_At';
    const lines = rows.map((r) =>
      [
        r.id,
        r.driver_id,
        `"${r.first_name} ${r.last_name}"`,
        r.order_id || '',
        r.transaction_type,
        r.amount,
        r.balance_before,
        r.balance_after,
        `"${String(r.description || '').replace(/"/g, '""')}"`,
        r.status,
        r.created_at,
      ].join(','),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="yagona-finance-ledger.csv"');
    res.send('\uFEFF' + [header, ...lines].join('\n'));
  }
}
