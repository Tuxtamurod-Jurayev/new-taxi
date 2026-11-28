import { formatSum } from '../lib/api';
import { MIcon } from './MIcon';

interface DriverFinancePanelProps {
  walletData: any;
  onBack: () => void;
}

export function DriverFinancePanel({ walletData, onBack }: DriverFinancePanelProps) {
  const w = walletData?.wallet;
  const stats = walletData?.stats;
  const txs: any[] = walletData?.transactions || [];
  const isBlocked = !walletData?.can_accept_orders || w?.status !== 'active';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="text-xs font-medium text-blue-600 hover:underline cursor-pointer flex items-center gap-1"
        >
          <MIcon name="arrow_back" className="text-[16px]" /> Orqaga
        </button>
        <div className="flex items-center gap-2">
          <span
            className={`px-2 py-0.5 rounded text-[11px] font-medium ${
              isBlocked
                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            }`}
          >
            {isBlocked ? 'Bloklangan' : 'Faol'}
          </span>
          <span className="text-xs font-medium text-slate-500">Haydovchi Moliyaviy Paneli</span>
        </div>
      </div>

      {!walletData?.can_accept_orders && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          Hisobingizda mablag‘ yetarli emas. Hisobingizni to‘ldirish uchun taxi park administratoriga
          murojaat qiling.
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <div className="p-3 rounded-lg bg-amber-300/90 border border-amber-300 text-slate-900">
          <div className="text-[11px] opacity-80">Joriy balans</div>
          <div className="text-base font-medium">{formatSum(w?.balance || 0)}</div>
        </div>
        <div className="p-3 rounded-lg bg-white border border-slate-200/70">
          <div className="text-[11px] text-slate-500">Mavjud (rezervsiz)</div>
          <div className="text-base font-medium text-blue-600">
            {formatSum(w?.available_balance || 0)}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-white border border-slate-200/70">
          <div className="text-[11px] text-slate-500">Bugungi komissiya</div>
          <div className="text-sm font-medium text-rose-600">
            {formatSum(stats?.today_commission || 0)}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-white border border-slate-200/70">
          <div className="text-[11px] text-slate-500">Oylik komissiya</div>
          <div className="text-sm font-medium text-rose-600">
            {formatSum(stats?.monthly_commission || 0)}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-white border border-slate-200/70">
          <div className="text-[11px] text-slate-500">Jami komissiya</div>
          <div className="text-sm font-medium text-slate-800">
            {formatSum(stats?.total_commission_paid || 0)}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-white border border-slate-200/70">
          <div className="text-[11px] text-slate-500">Bajarilgan buyurtmalar</div>
          <div className="text-sm font-medium text-emerald-700">{stats?.total_trips || 0} ta</div>
        </div>
      </div>

      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] text-slate-600 flex items-center gap-2">
        <MIcon name="admin_panel_settings" className="text-[16px] text-blue-600 shrink-0" />
        <span>
          Balansni to‘ldirish faqat taxi park administratori tomonidan amalga oshiriladi.
        </span>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-500 uppercase">
          Moliyaviy tarix ({txs.length})
        </div>
        <div className="space-y-1.5 max-h-64 overflow-y-auto">
          {txs.length === 0 ? (
            <div className="text-xs text-slate-400 text-center py-4">
              Hozircha moliyaviy operatsiyalar yo‘q
            </div>
          ) : (
            txs.map((tx) => (
              <div
                key={tx.id}
                className="p-2.5 rounded-lg bg-white border border-slate-200/70 text-xs space-y-1"
              >
                <div className="flex justify-between items-center">
                  <span className="font-medium text-slate-800">{tx.description}</span>
                  <span
                    className={`font-medium ${
                      tx.amount >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {tx.amount >= 0 ? '+' : ''}
                    {formatSum(tx.amount)}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>
                    {formatSum(tx.balance_before)} → {formatSum(tx.balance_after)}
                  </span>
                  <span>{new Date(tx.created_at).toLocaleString('uz-UZ')}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
