import { useState } from 'react';
import { apiFetch, formatSum } from '../lib/api';
import { MIcon } from './MIcon';

interface DriverFinancePanelProps {
  walletData: any;
  onBack: () => void;
  onUpdated: (newWalletData: any) => void;
}

export function DriverFinancePanel({
  walletData,
  onBack,
  onUpdated,
}: DriverFinancePanelProps) {
  const [amount, setAmount] = useState(20000);
  const [provider, setProvider] = useState<'payme' | 'click' | 'uzum'>('payme');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const w = walletData?.wallet;
  const stats = walletData?.stats;
  const txs: any[] = walletData?.transactions || [];

  async function handleTopup(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const topup = await apiFetch('/api/finance/topup/initiate', {
        method: 'POST',
        body: JSON.stringify({ amount: Number(amount), provider }),
      });
      const updated = await apiFetch('/api/finance/topup/callback', {
        method: 'POST',
        body: JSON.stringify({
          topupId: topup.id,
          providerTransactionId: `${provider}_${Date.now()}`,
          status: 'confirmed',
        }),
      });
      onUpdated(updated);
      setMsg(`Hisobingiz ${formatSum(amount)} ga muvaffaqiyatli to‘ldirildi!`);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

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
        <span className="text-xs font-medium text-slate-500">Haydovchi Moliyaviy Paneli</span>
      </div>

      {!walletData?.can_accept_orders && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          Hisobingizda mablag&apos; yetarli emas. Buyurtmalarni qabul qilish uchun balansingizni
          to&apos;ldiring.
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
          <div className="text-[11px] text-slate-500">To‘langan komissiya</div>
          <div className="text-sm font-medium text-rose-600">
            {formatSum(stats?.total_commission_paid || 0)}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-white border border-slate-200/70">
          <div className="text-[11px] text-slate-500">Umumiy daromad</div>
          <div className="text-sm font-medium text-emerald-700">
            {formatSum(stats?.total_earned || 0)}
          </div>
        </div>
      </div>

      <form
        onSubmit={handleTopup}
        className="p-3.5 rounded-lg bg-white border border-slate-200/70 space-y-2.5 text-xs"
      >
        <div className="font-medium text-slate-800 flex items-center gap-1.5">
          <MIcon name="add_card" className="text-[17px] text-blue-600" />
          Hisobni to‘ldirish
        </div>
        {msg && (
          <div className="p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
            {msg}
          </div>
        )}
        {err && (
          <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700">
            {err}
          </div>
        )}
        <div className="grid grid-cols-3 gap-1.5">
          {[10000, 20000, 50000].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAmount(preset)}
              className={`py-1.5 rounded border cursor-pointer ${
                amount === preset
                  ? 'bg-blue-50 border-blue-300 text-blue-700'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              {formatSum(preset)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={1000}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
            required
          />
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as any)}
            className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
          >
            <option value="payme">Payme</option>
            <option value="click">Click</option>
            <option value="uzum">Uzum Bank</option>
          </select>
        </div>
        <button
          disabled={busy}
          className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer disabled:opacity-50"
        >
          To‘lovni tasdiqlash
        </button>
      </form>

      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-500 uppercase">
          Moliyaviy tarix ({txs.length})
        </div>
        <div className="space-y-1.5 max-h-60 overflow-y-auto">
          {txs.map((tx) => (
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
          ))}
        </div>
      </div>
    </div>
  );
}
