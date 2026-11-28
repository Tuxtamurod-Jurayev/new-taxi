import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { apiFetch, formatSum, getToken } from '../lib/api';

export function AdminFinancePanel() {
  const [data, setData] = useState<any | null>(null);
  const [settings, setSettings] = useState({
    commission_percentage: 10,
    minimum_balance: 5000,
    topup_limit: 5000000,
  });
  const [adjustDriverId, setAdjustDriverId] = useState('');
  const [adjustAmount, setAdjustAmount] = useState(20000);
  const [adjustType, setAdjustType] = useState<'admin_credit' | 'admin_debit' | 'refund'>(
    'admin_credit',
  );
  const [adjustReason, setAdjustReason] = useState('');
  const [debtsData, setDebtsData] = useState<any | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const [res, debtsRes] = await Promise.all([
      apiFetch('/api/finance/admin/dashboard'),
      apiFetch('/api/finance/admin/debts').catch(() => null),
    ]);
    setData(res);
    if (debtsRes) setDebtsData(debtsRes);
    if (res.settings) {
      setSettings({
        commission_percentage: res.settings.commission_percentage,
        minimum_balance: res.settings.minimum_balance,
        topup_limit: res.settings.topup_limit,
      });
    }
    if (!adjustDriverId && res.wallets?.length > 0) {
      setAdjustDriverId(res.wallets[0].driver_id);
    }
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/finance/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    setMsg('Komissiya va minimal balans sozlamalari saqlandi.');
    load();
  }

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustDriverId || !adjustReason.trim()) return;
    await apiFetch(`/api/finance/admin/drivers/${adjustDriverId}/adjust`, {
      method: 'POST',
      body: JSON.stringify({
        amount: Number(adjustAmount),
        type: adjustType,
        reason: adjustReason,
      }),
    });
    setAdjustReason('');
    setMsg('Haydovchi balansi yangilandi va audit jurnaliga yozildi.');
    load();
  }

  async function exportCsv() {
    const res = await fetch('/api/finance/admin/export', {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yagona-finance-ledger.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!data) return <div className="text-xs text-slate-500">Moliya yuklanmoqda...</div>;
  const k = data.kpis;

  return (
    <div className="space-y-6 text-xs">
      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-medium">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: 'Jami haydovchilar balansi', val: formatSum(k.totalDriversBalance) },
          { label: 'Jami komissiya', val: formatSum(k.totalCommission) },
          { label: 'Bugun / Hafta / Oy', val: `${formatSum(k.todayCommission)} / ${formatSum(k.weeklyCommission)}` },
          { label: 'Yetarli / Yetarsiz / Qarzdor', val: `${k.sufficientCount} / ${k.insufficientCount} / ${k.debtorCount}` },
          { label: 'To‘ldirishlar / Qaytarilgan', val: `${formatSum(k.totalTopups)} / ${formatSum(k.totalRefunds)}` },
        ].map((card) => (
          <div
            key={card.label}
            className="p-4 rounded-lg bg-white border border-slate-200/70 shadow-xs"
          >
            <div className="text-slate-500">{card.label}</div>
            <div className="text-sm font-medium text-slate-900 mt-1">{card.val}</div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <form
          onSubmit={saveSettings}
          className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs"
        >
          <div className="font-medium text-sm text-slate-900">
            Komissiya va Minimal Balans Sozlamalari
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-slate-500 mb-1">Komissiya (%)</label>
              <input
                type="number"
                min={0}
                max={50}
                value={settings.commission_percentage}
                onChange={(e) =>
                  setSettings({ ...settings, commission_percentage: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Min. balans (so‘m)</label>
              <input
                type="number"
                value={settings.minimum_balance}
                onChange={(e) =>
                  setSettings({ ...settings, minimum_balance: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">To‘ldirish limiti</label>
              <input
                type="number"
                value={settings.topup_limit}
                onChange={(e) =>
                  setSettings({ ...settings, topup_limit: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              />
            </div>
          </div>
          <button className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-medium cursor-pointer">
            Sozlamalarni saqlash
          </button>
        </form>

        <form
          onSubmit={handleAdjust}
          className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs"
        >
          <div className="font-medium text-sm text-slate-900">
            Haydovchi balansini qo‘lda o‘zgartirish (Audit bilan)
          </div>
          <div className="grid grid-cols-3 gap-2">
            <select
              value={adjustDriverId}
              onChange={(e) => setAdjustDriverId(e.target.value)}
              className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
            >
              {data.wallets.map((w: any) => (
                <option key={w.driver_id} value={w.driver_id}>
                  {w.first_name} {w.last_name} ({formatSum(w.balance)})
                </option>
              ))}
            </select>
            <select
              value={adjustType}
              onChange={(e) => setAdjustType(e.target.value as any)}
              className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
            >
              <option value="admin_credit">Balans qo‘shish (+)</option>
              <option value="admin_debit">Balans yechish (-)</option>
              <option value="refund">Qaytarish (Refund +)</option>
            </select>
            <input
              type="number"
              min={100}
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              required
            />
          </div>
          <div className="flex gap-2">
            <input
              placeholder="Sabab (majburiy, masalan: Naqd to'ldirish)"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              required
            />
            <button className="px-4 py-2 rounded-lg bg-blue-600 text-white font-medium cursor-pointer">
              Bajarish
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="font-medium text-sm text-slate-900">
            So‘nggi moliyaviy operatsiyalar ({data.transactions.length})
          </span>
          <button
            onClick={exportCsv}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 text-white font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> CSV / Excel eksport
          </button>
        </div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200/70">
              <tr>
                <th className="p-2.5">Haydovchi</th>
                <th className="p-2.5">Turi</th>
                <th className="p-2.5">Summa</th>
                <th className="p-2.5">Oldingi → Keyingi</th>
                <th className="p-2.5">Izoh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.transactions.map((tx: any) => (
                <tr key={tx.id}>
                  <td className="p-2.5 font-medium text-slate-900">
                    {tx.first_name} {tx.last_name}
                  </td>
                  <td className="p-2.5 text-slate-600">{tx.transaction_type}</td>
                  <td
                    className={`p-2.5 font-medium ${
                      tx.amount >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {tx.amount >= 0 ? '+' : ''}
                    {formatSum(tx.amount)}
                  </td>
                  <td className="p-2.5 text-slate-500">
                    {formatSum(tx.balance_before)} → {formatSum(tx.balance_after)}
                  </td>
                  <td className="p-2.5 text-slate-600">{tx.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {debtsData && (
        <div className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-sm text-slate-900">
              Mijoz kutish qarzlari va haydovchi kompensatsiyalari ({debtsData.debts.length})
            </span>
            <span className="text-xs text-slate-500">
              Ochiq qarz: {formatSum(debtsData.kpis.totalUnpaid)} • To‘langan:{' '}
              {formatSum(debtsData.kpis.totalPaid)}
            </span>
          </div>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200/70">
                <tr>
                  <th className="p-2.5">Mijoz</th>
                  <th className="p-2.5">Haydovchi</th>
                  <th className="p-2.5">Kutish</th>
                  <th className="p-2.5">Qarz</th>
                  <th className="p-2.5">Holat</th>
                  <th className="p-2.5">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {debtsData.debts.map((d: any) => (
                  <tr key={d.id}>
                    <td className="p-2.5 font-medium text-slate-900">
                      {d.customer_first_name} {d.customer_last_name}
                    </td>
                    <td className="p-2.5 text-slate-600">
                      {d.driver_first_name} {d.driver_last_name}
                    </td>
                    <td className="p-2.5 text-slate-600">
                      {d.billable_wait_seconds ?? 0} s ({formatSum(d.rate_per_min ?? 0)}/daq)
                    </td>
                    <td className="p-2.5 font-medium text-rose-600">
                      {formatSum(d.remaining_amount)} / {formatSum(d.original_amount ?? d.amount ?? 0)}
                    </td>
                    <td className="p-2.5 text-slate-600">{d.status}</td>
                    <td className="p-2.5">
                      {d.status === 'unpaid' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/finance/admin/debts/${d.id}/adjust`, {
                              method: 'POST',
                              body: JSON.stringify({
                                action: 'waive',
                                reason: 'Administrator tomonidan bekor qilindi',
                              }),
                            });
                            setMsg('Mijoz qarzi bekor qilindi.');
                            load();
                          }}
                          className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                        >
                          Qarzni kechish
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
