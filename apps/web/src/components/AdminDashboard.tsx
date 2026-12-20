import { useEffect, useState } from 'react';
import {
  RiBarChartBoxFill,
  RiCarFill,
  RiCheckboxCircleFill,
  RiCloseLine,
  RiDashboardFill,
  RiDownload2Fill,
  RiEqualizerFill,
  RiFileList3Fill,
  RiGroupFill,
  RiSettings4Fill,
  RiShieldStarFill,
  RiTruckFill,
  RiWallet3Fill,
} from 'react-icons/ri';
import { Socket } from 'socket.io-client';
import { apiFetch, formatSum, getToken } from '../lib/api';
import { AdminFinancePanel } from './AdminFinancePanel';
import { AdminVehicleCatalogPanel } from './AdminVehicleCatalogPanel';
import { TaxiMap } from './TaxiMap';

const TARIFF_OPTIONS = [
  { id: 'tar_standard', label: 'Standart', img: '/tariffs/standart-car.png' },
  { id: 'tar_comfort', label: 'Komfort', img: '/tariffs/komfort-car.png' },
  { id: 'tar_business', label: 'Biznes', img: '/tariffs/biznes-car.png' },
];

function getDefaultTariffsForModel(modelName: string): string[] {
  const n = (modelName || '').toLowerCase();
  if (/malibu|tahoe|traverse|suburban|camry|e-class|s-class|5 series|l9|exee|bmw|mercedes/.test(n)) {
    return ['tar_standard', 'tar_comfort', 'tar_business'];
  }
  if (/gentra|lacetti|k5|elantra|tracker|captiva|equinox|chazor|monza|sonata|onix|tucson|sportage/.test(n)) {
    return ['tar_standard', 'tar_comfort'];
  }
  return ['tar_standard'];
}

interface AdminDashboardProps {
  socket: Socket | null;
}

export function AdminDashboard({ socket }: AdminDashboardProps) {
  const [tab, setTab] = useState<
    | 'overview'
    | 'finance'
    | 'drivers'
    | 'catalog'
    | 'customers'
    | 'orders'
    | 'tariffs'
    | 'cargo'
    | 'settings'
    | 'reports'
  >('overview');
  const [dashboard, setDashboard] = useState<any | null>(null);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [complaints, setComplaints] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [orderFilter, setOrderFilter] = useState<string>('');
  const [tariffs, setTariffs] = useState<any[]>([]);
  const [cargoOrders, setCargoOrders] = useState<any[]>([]);
  const [cargoVehicles, setCargoVehicles] = useState<any[]>([]);
  const [settings, setSettings] = useState<any | null>(null);
  const [dispatchSettings, setDispatchSettings] = useState<any | null>(null);
  const [branding, setBranding] = useState<any | null>(null);
  const [monitoring, setMonitoring] = useState<any | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [reports, setReports] = useState<any | null>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [newDriver, setNewDriver] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    username: '',
    password: '',
    passportNumber: '',
    licenseNumber: '',
    serviceType: 'passenger' as 'passenger' | 'cargo',
    brandId: 'brand_chevrolet',
    modelId: 'mod_chev_cobalt',
    trimId: '',
    year: new Date().getFullYear(),
    colorId: 'col_oq',
    plateNumber: '',
    initialBalance: 20000,
    putOnline: true,
    allowedTariffs: ['tar_standard'] as string[],
  });
  const [catalogBrands, setCatalogBrands] = useState<any[]>([]);
  const [catalogModels, setCatalogModels] = useState<any[]>([]);
  const [catalogColors, setCatalogColors] = useState<any[]>([]);
  const [driverAccounts, setDriverAccounts] = useState<any[]>([]);
  const [createdCredentials, setCreatedCredentials] = useState<{
    username: string;
    password: string;
  } | null>(null);

  async function loadAll() {
    const [dash, drv, cust, cmp, ord, tar, rep, lg, crgOrd, crgVeh, cfg, dsCfg, brRes, colRes, accRes, brandRes, monRes] = await Promise.all([
      apiFetch('/api/admin/dashboard'),
      apiFetch('/api/admin/drivers'),
      apiFetch('/api/admin/customers'),
      apiFetch('/api/admin/complaints'),
      apiFetch(`/api/admin/orders${orderFilter ? `?status=${orderFilter}` : ''}`),
      apiFetch('/api/admin/tariffs'),
      apiFetch('/api/admin/reports'),
      apiFetch('/api/admin/logs'),
      apiFetch('/api/admin/cargo-orders'),
      apiFetch('/api/admin/cargo-vehicles'),
      apiFetch('/api/admin/settings'),
      apiFetch('/api/admin/dispatch-settings').catch(() => null),
      apiFetch('/api/catalog/brands').catch(() => []),
      apiFetch('/api/catalog/colors').catch(() => []),
      apiFetch('/api/admin/driver-accounts').catch(() => []),
      apiFetch('/api/catalog/branding').catch(() => null),
      apiFetch('/api/admin/system/monitoring').catch(() => null),
    ]);
    setDashboard(dash);
    setDrivers(drv);
    setCustomers(cust);
    setComplaints(cmp);
    setOrders(ord);
    setTariffs(tar);
    setReports(rep);
    setLogs(lg);
    setCargoOrders(crgOrd);
    setCargoVehicles(crgVeh);
    setSettings(cfg);
    if (dsCfg) setDispatchSettings(dsCfg);
    if (brandRes) setBranding(brandRes);
    if (monRes) setMonitoring(monRes);
    setCatalogBrands(brRes);
    setCatalogColors(colRes);
    setDriverAccounts(accRes);
    if (newDriver.brandId) {
      apiFetch(`/api/catalog/brands/${newDriver.brandId}/models`)
        .then(setCatalogModels)
        .catch(() => {});
    }
  }

  useEffect(() => {
    loadAll();
  }, [orderFilter]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => loadAll();
    socket.on('order:new', refresh);
    socket.on('order:updated', refresh);
    socket.on('driver:location', refresh);
    return () => {
      socket.off('order:new', refresh);
      socket.off('order:updated', refresh);
      socket.off('driver:location', refresh);
    };
  }, [socket, orderFilter]);

  async function verifyDriver(driverId: string, status: 'approved' | 'rejected' | 'blocked') {
    await apiFetch(`/api/admin/drivers/${driverId}/verify`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    loadAll();
  }

  async function toggleDriverLine(driverId: string, isOnline: boolean) {
    await apiFetch(`/api/admin/drivers/${driverId}/line`, {
      method: 'POST',
      body: JSON.stringify({ isOnline }),
    });
    loadAll();
  }

  async function handleCreateDriver(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch('/api/admin/drivers', {
      method: 'POST',
      body: JSON.stringify(newDriver),
    });
    if (res?.credentials) {
      setCreatedCredentials(res.credentials);
    }
    setNewDriver({
      ...newDriver,
      firstName: '',
      lastName: '',
      phone: '',
      username: '',
      password: '',
      passportNumber: '',
      licenseNumber: '',
      plateNumber: '',
    });
    loadAll();
  }

  async function blockCustomer(userId: string, blocked: boolean) {
    await apiFetch(`/api/admin/customers/${userId}/block`, {
      method: 'POST',
      body: JSON.stringify({ blocked }),
    });
    loadAll();
  }

  async function cancelOrder(orderId: string) {
    await apiFetch(`/api/admin/orders/${orderId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Administrator bekor qildi' }),
    });
    loadAll();
  }

  async function resolveComplaint(id: string) {
    await apiFetch(`/api/admin/complaints/${id}/resolve`, { method: 'POST' });
    loadAll();
  }

  async function saveTariff(tar: any) {
    await apiFetch(`/api/admin/tariffs/${tar.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        base_fare: Number(tar.base_fare),
        per_km_rate: Number(tar.per_km_rate),
        min_fare: Number(tar.min_fare),
        free_wait_seconds: Number(tar.free_wait_seconds),
        wait_rate_per_min: Number(tar.wait_rate_per_min),
        cancel_fee: Number(tar.cancel_fee),
      }),
    });
    loadAll();
  }

  async function downloadCsv() {
    const res = await fetch('/api/admin/reports/export', {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yagona-taxi-hisobot.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const kpis = dashboard?.kpis;

  const navItems = [
    { id: 'overview', label: 'Umumiy & Jonli Xarita', icon: RiDashboardFill },
    { id: 'finance', label: 'Moliya & Komissiya', icon: RiWallet3Fill },
    { id: 'drivers', label: 'Haydovchilar', icon: RiGroupFill },
    { id: 'customers', label: 'Mijozlar & Shikoyatlar', icon: RiShieldStarFill },
    { id: 'orders', label: 'Buyurtmalar', icon: RiFileList3Fill },
    { id: 'tariffs', label: 'Tariflar', icon: RiEqualizerFill },
    { id: 'catalog', label: 'Avtomobillar', icon: RiCarFill },
    { id: 'cargo', label: 'Yuk xizmati', icon: RiTruckFill },
    { id: 'settings', label: 'Sozlamalar', icon: RiSettings4Fill },
    { id: 'reports', label: 'Hisobotlar & Audit', icon: RiBarChartBoxFill },
  ];

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F3F4F6] text-[#171717] flex flex-col md:flex-row">
      {/* Mobile Top Tabs */}
      <div className="md:hidden bg-white border-b border-black/5 px-3 py-2 flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as any)}
              className={`px-3 py-2 rounded-[10px] text-xs font-medium flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
                active
                  ? 'bg-[#FFC107] text-[#171717]'
                  : 'bg-[#F3F4F6] text-[#444444] hover:text-[#171717]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Collapsible Sidebar (Desktop) */}
      <aside
        className={`hidden md:flex bg-white border-r border-black/5 shrink-0 transition-all duration-200 flex-col justify-between ${
          sidebarOpen ? 'w-60' : 'w-[68px]'
        }`}
      >
        <div className="p-3 space-y-1">
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="w-full px-3 py-2 rounded-[10px] bg-[#F3F4F6] hover:bg-slate-200/70 text-[#444444] text-xs font-medium flex items-center justify-between cursor-pointer mb-2 transition"
          >
            {sidebarOpen && <span>Boshqaruv menyusi</span>}
            <span>{sidebarOpen ? '◀' : '▶'}</span>
          </button>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as any)}
                title={item.label}
                className={`w-full px-3 py-2.5 rounded-[12px] text-[13px] font-medium flex items-center gap-2.5 transition cursor-pointer ${
                  active
                    ? 'bg-[#FFC107] text-[#171717] shadow-xs'
                    : 'text-[#444444] hover:bg-[#F3F4F6] hover:text-[#171717]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {sidebarOpen && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 p-4 md:p-6 space-y-5 overflow-x-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-[16px] px-4 py-3 border border-black/5">
          <div>
            <div className="text-base font-semibold text-[#171717]">
              {navItems.find((n) => n.id === tab)?.label}
            </div>
            {monitoring && (
              <div className="text-[11px] text-[#444444]">
                Server: {monitoring.uptimeSeconds}s • RAM: {monitoring.memoryMb} MB • DB:{' '}
                <span className="text-[#16A36A] font-medium">{monitoring.dbIntegrity}</span> •
                Bildirishnomalar: {monitoring.notificationsSent}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {backupMsg && (
              <span className="text-xs text-[#16A36A] bg-[#16A36A]/10 px-3 py-1.5 rounded-[8px]">
                {backupMsg}
              </span>
            )}
            <button
              type="button"
              onClick={async () => {
                const res = await apiFetch('/api/admin/system/backup', { method: 'POST' });
                setBackupMsg(`Zaxira: ${res.filename} (${res.integrity})`);
              }}
              className="px-3.5 py-2 rounded-[10px] bg-[#171717] text-[#FFC107] text-xs font-medium cursor-pointer"
            >
              Zaxira nusxa (Backup)
            </button>
          </div>
        </div>

      {tab === 'overview' && kpis && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Jami mijozlar', val: kpis.totalCustomers },
              { label: 'Jami haydovchilar', val: kpis.totalDrivers },
              { label: 'Onlayn / Offlayn', val: `${kpis.onlineDrivers} / ${kpis.offlineDrivers}` },
              { label: 'Faol buyurtmalar', val: kpis.activeOrders },
              { label: 'Bajarilgan / Bekor', val: `${kpis.completedOrders} / ${kpis.cancelledOrders}` },
              { label: 'Bugungi tushum', val: formatSum(kpis.todayRevenue) },
              { label: 'Umumiy tushum', val: formatSum(kpis.totalRevenue) },
            ].map((c) => (
              <div
                key={c.label}
                className="p-4 rounded-[16px] bg-white border border-black/5 shadow-xs"
              >
                <div className="text-xs text-[#444444]">{c.label}</div>
                <div className="text-lg font-medium text-[#171717] mt-1 tabular-nums">{c.val}</div>
              </div>
            ))}
          </div>

          <div className="h-[460px] rounded-[20px] overflow-hidden border border-black/5 shadow-xs bg-white">
            <TaxiMap nearbyDrivers={dashboard.liveDrivers || []} />
          </div>
        </div>
      )}

      {tab === 'finance' && <AdminFinancePanel />}

      {tab === 'catalog' && <AdminVehicleCatalogPanel />}

      {tab === 'drivers' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateDriver}
            className="bg-white border border-slate-200/70 rounded-lg p-4 shadow-xs space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="font-medium text-sm text-slate-900">
                Yangi haydovchi qo‘shish (faqat Admin)
              </div>
              <button
                type="button"
                onClick={async () => {
                  const creds = await apiFetch('/api/admin/drivers/generate-credentials', {
                    method: 'POST',
                  });
                  setNewDriver({ ...newDriver, username: creds.username, password: creds.password });
                  setCreatedCredentials(creds);
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-300 hover:bg-amber-400 text-slate-900 font-medium cursor-pointer"
              >
                Login yaratish
              </button>
            </div>

            {createdCredentials && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between">
                <span>
                  Haydovchi kirish ma’lumotlari — Login: <b>{createdCredentials.username}</b> •
                  Parol: <b>{createdCredentials.password}</b>
                </span>
                <button
                  type="button"
                  onClick={() => setCreatedCredentials(null)}
                  className="text-[11px] underline cursor-pointer"
                >
                  Yopish
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <input
                placeholder="Ism"
                value={newDriver.firstName}
                onChange={(e) => setNewDriver({ ...newDriver, firstName: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                required
              />
              <input
                placeholder="Familiya"
                value={newDriver.lastName}
                onChange={(e) => setNewDriver({ ...newDriver, lastName: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                required
              />
              <input
                placeholder="Telefon (+99890...)"
                value={newDriver.phone}
                onChange={(e) => setNewDriver({ ...newDriver, phone: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                required
              />
              <select
                value={newDriver.serviceType}
                onChange={(e) =>
                  setNewDriver({
                    ...newDriver,
                    serviceType: e.target.value as 'passenger' | 'cargo',
                  })
                }
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              >
                <option value="passenger">Yo‘lovchi tashish</option>
                <option value="cargo">Yuk tashish</option>
              </select>

              <select
                value={newDriver.brandId}
                onChange={async (e) => {
                  const brandId = e.target.value;
                  const models = await apiFetch(`/api/catalog/brands/${brandId}/models`).catch(
                    () => [],
                  );
                  setCatalogModels(models);
                  setNewDriver({
                    ...newDriver,
                    brandId,
                    modelId: models[0]?.id || '',
                    trimId: models[0]?.trims?.[0]?.id || '',
                  });
                }}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              >
                {catalogBrands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                value={newDriver.modelId}
                onChange={(e) => {
                  const modelId = e.target.value;
                  const mod = catalogModels.find((m) => m.id === modelId);
                  setNewDriver({
                    ...newDriver,
                    modelId,
                    trimId: mod?.trims?.[0]?.id || '',
                    allowedTariffs: getDefaultTariffsForModel(mod?.name || ''),
                  });
                }}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
              >
                {catalogModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.vehicle_category})
                  </option>
                ))}
              </select>

              <select
                value={newDriver.trimId}
                onChange={(e) => setNewDriver({ ...newDriver, trimId: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              >
                <option value="">Komplektatsiya</option>
                {(catalogModels.find((m) => m.id === newDriver.modelId)?.trims || []).map(
                  (tr: any) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name}
                    </option>
                  ),
                )}
              </select>

              <select
                value={newDriver.year}
                onChange={(e) => setNewDriver({ ...newDriver, year: Number(e.target.value) })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              >
                {Array.from({ length: 20 }, (_, i) => new Date().getFullYear() - i).map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}-yil
                  </option>
                ))}
              </select>

              <select
                value={newDriver.colorId}
                onChange={(e) => setNewDriver({ ...newDriver, colorId: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              >
                {catalogColors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name_uz}
                  </option>
                ))}
              </select>

              <input
                placeholder="Davlat raqami (01 A 777 AA)"
                value={newDriver.plateNumber}
                onChange={(e) => setNewDriver({ ...newDriver, plateNumber: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                required
              />
              <input
                placeholder="Login (avto yoki qo‘lda)"
                value={newDriver.username}
                onChange={(e) => setNewDriver({ ...newDriver, username: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              />
              <input
                placeholder="Parol (avto yoki qo‘lda)"
                value={newDriver.password}
                onChange={(e) => setNewDriver({ ...newDriver, password: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              />
              <input
                type="number"
                min={0}
                placeholder="Boshlang‘ich balans (so‘m)"
                value={newDriver.initialBalance}
                onChange={(e) =>
                  setNewDriver({ ...newDriver, initialBalance: Number(e.target.value) })
                }
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              />
            </div>
            <div className="pt-2 border-t border-slate-200 space-y-2">
              <div className="text-xs font-medium text-slate-900">
                Ruxsat etilgan tariflar (modelga qarab avtomatik ochiladi, o‘zgartirish mumkin):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {TARIFF_OPTIONS.map((t) => {
                  const checked = newDriver.allowedTariffs.includes(t.id);
                  return (
                    <label
                      key={t.id}
                      className={`flex items-center gap-2.5 p-2.5 rounded-[12px] border cursor-pointer transition ${
                        checked
                          ? 'bg-amber-50 border-amber-500 text-slate-900'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...newDriver.allowedTariffs, t.id]))
                            : newDriver.allowedTariffs.filter((x) => x !== t.id);
                          setNewDriver({
                            ...newDriver,
                            allowedTariffs: next.length > 0 ? next : ['tar_standard'],
                          });
                        }}
                        className="h-4 w-4 accent-amber-500"
                      />
                      <img src={t.img} alt={t.label} className="h-8 w-14 object-contain shrink-0" />
                      <span className="font-medium text-xs">{t.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-slate-800">
                <input
                  type="checkbox"
                  checked={newDriver.putOnline}
                  onChange={(e) => setNewDriver({ ...newDriver, putOnline: e.target.checked })}
                  className="h-4 w-4 accent-green-600"
                />
                Darhol linyaga chiqarish (Onlayn)
              </label>
              <button className="px-5 py-2.5 rounded-[10px] bg-amber-400 hover:bg-amber-500 text-slate-950 font-medium cursor-pointer transition">
                Haydovchini qo‘shish
              </button>
            </div>
          </form>

          {driverAccounts.length > 0 && (
            <div className="bg-white border border-slate-200/70 rounded-lg overflow-x-auto shadow-xs">
              <div className="p-3 border-b border-slate-200/70 font-medium text-xs text-slate-800">
                Haydovchi akkauntlari va 10 kunlik sessiya nazorati ({driverAccounts.length})
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200/70">
                  <tr>
                    <th className="p-2.5">Haydovchi</th>
                    <th className="p-2.5">Login</th>
                    <th className="p-2.5">Avtomobil / Rang</th>
                    <th className="p-2.5">Holat</th>
                    <th className="p-2.5">Oxirgi kirish</th>
                    <th className="p-2.5">Amallar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {driverAccounts.map((acc) => (
                    <tr key={acc.driver_id}>
                      <td className="p-2.5">
                        <div className="font-medium text-slate-900">
                          {acc.first_name} {acc.last_name}
                        </div>
                        <div className="text-[11px] text-slate-500">{acc.phone}</div>
                      </td>
                      <td className="p-2.5 font-mono">{acc.username || '—'}</td>
                      <td className="p-2.5">
                        <div>
                          {acc.brand} {acc.model} • {acc.color} ({acc.plate_number})
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {TARIFF_OPTIONS.map((t) => {
                            const cur: string[] = Array.isArray(acc.allowed_tariffs)
                              ? acc.allowed_tariffs
                              : ['tar_standard'];
                            const on = cur.includes(t.id);
                            return (
                              <label
                                key={t.id}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] cursor-pointer ${
                                  on
                                    ? 'bg-amber-50 border-amber-500 text-slate-900'
                                    : 'bg-slate-50 border-slate-200 text-slate-400'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={on}
                                  onChange={async (e) => {
                                    const next = e.target.checked
                                      ? Array.from(new Set([...cur, t.id]))
                                      : cur.filter((x) => x !== t.id);
                                    if (next.length === 0) return;
                                    await apiFetch(`/api/admin/drivers/${acc.driver_id}/tariffs`, {
                                      method: 'PUT',
                                      body: JSON.stringify({ allowedTariffs: next }),
                                    });
                                    loadAll();
                                  }}
                                  className="h-3 w-3 accent-amber-500"
                                />
                                {t.label}
                              </label>
                            );
                          })}
                        </div>
                      </td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] ${
                            acc.account_status === 'expired'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : acc.is_blocked
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {acc.account_status === 'expired'
                            ? 'Muddati tugagan'
                            : acc.is_blocked
                              ? 'Bloklangan'
                              : 'Faol'}
                        </span>
                      </td>
                      <td className="p-2.5 text-slate-500">
                        {acc.last_login_at
                          ? new Date(acc.last_login_at).toLocaleString('uz-UZ')
                          : 'Kirilmagan'}
                      </td>
                      <td className="p-2.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await apiFetch(
                              `/api/admin/driver-accounts/${acc.driver_id}/reactivate`,
                              { method: 'POST', body: JSON.stringify({ resetPassword: true }) },
                            );
                            if (r?.newPassword) {
                              setCreatedCredentials({
                                username: acc.username || acc.phone,
                                password: r.newPassword,
                              });
                            }
                            loadAll();
                          }}
                          className="px-2 py-1 rounded bg-blue-50 text-blue-700 border border-blue-200 cursor-pointer"
                        >
                          Faollashtirish / Parol
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(
                              `/api/admin/driver-accounts/${acc.driver_id}/revoke-sessions`,
                              { method: 'POST' },
                            );
                            loadAll();
                          }}
                          className="px-2 py-1 rounded bg-slate-100 text-slate-700 border border-slate-200 cursor-pointer"
                        >
                          Sessiyani yopish
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="bg-white border border-slate-200/70 rounded-lg overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200/70">
                <tr>
                  <th className="p-3">Haydovchi</th>
                  <th className="p-3">Xizmat turi</th>
                  <th className="p-3">Avtomobil</th>
                  <th className="p-3">Holat / Liniya</th>
                  <th className="p-3">Amallar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {drivers.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 transition">
                    <td className="p-3">
                      <div className="font-semibold text-slate-900">
                        {d.first_name} {d.last_name}
                      </div>
                      <div className="text-slate-500 font-mono">{d.phone}</div>
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded font-medium ${
                          d.service_type === 'cargo'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}
                      >
                        {d.service_type === 'cargo' ? 'Yuk' : 'Yo‘lovchi'}
                      </span>
                    </td>
                    <td className="p-3">
                      {d.brand} {d.model} ({d.color})
                      <div className="font-mono text-blue-600 font-medium">{d.plate_number}</div>
                    </td>
                    <td className="p-3 space-y-1">
                      <div>
                        <span
                          className={`px-2 py-0.5 rounded font-medium uppercase ${
                            d.verification_status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : d.verification_status === 'pending'
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {d.verification_status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {d.is_online ? 'Linyada (Onlayn)' : 'Linyada emas'}
                      </div>
                    </td>
                    <td className="p-3 flex flex-wrap gap-1.5">
                      {d.verification_status === 'approved' && (
                        <button
                          onClick={() => toggleDriverLine(d.id, !d.is_online)}
                          className={`px-2.5 py-1.5 rounded-lg font-medium cursor-pointer transition ${
                            d.is_online
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-blue-600 text-white'
                          }`}
                        >
                          {d.is_online ? 'Linyadan tushirish' : 'Linyaga chiqarish'}
                        </button>
                      )}
                      {d.verification_status !== 'approved' && (
                        <button
                          onClick={() => verifyDriver(d.id, 'approved')}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-medium flex items-center gap-1 cursor-pointer transition"
                        >
                          <RiCheckboxCircleFill className="h-3.5 w-3.5" /> Tasdiqlash
                        </button>
                      )}
                      {d.verification_status !== 'blocked' && (
                        <button
                          onClick={() => verifyDriver(d.id, 'blocked')}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-medium flex items-center gap-1 cursor-pointer transition"
                        >
                          <RiCloseLine className="h-3.5 w-3.5" /> Bloklash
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

      {tab === 'customers' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200/70 rounded-2xl p-4 space-y-3 shadow-xs">
            <h3 className="font-medium text-sm text-slate-900">Mijozlar</h3>
            {customers.map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-medium text-slate-900">
                    {c.first_name} {c.last_name}
                  </div>
                  <div className="text-slate-500">
                    {c.phone} • {c.total_orders} buyurtma
                  </div>
                </div>
                <button
                  onClick={() => blockCustomer(c.user_id, !c.is_blocked)}
                  className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer transition ${
                    c.is_blocked
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                  }`}
                >
                  {c.is_blocked ? 'Faollashtirish' : 'Bloklash'}
                </button>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200/70 rounded-2xl p-4 space-y-3 shadow-xs">
            <h3 className="font-medium text-sm text-slate-900">Shikoyatlar</h3>
            {complaints.map((cmp) => (
              <div
                key={cmp.id}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs space-y-1.5"
              >
                <div className="flex justify-between items-center font-medium">
                  <span className="text-slate-900">{cmp.subject}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full uppercase text-[10px] ${
                      cmp.status === 'resolved'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {cmp.status}
                  </span>
                </div>
                <p className="text-slate-600">{cmp.description}</p>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-slate-500">
                    {cmp.first_name} {cmp.last_name} ({cmp.phone})
                  </span>
                  {cmp.status !== 'resolved' && (
                    <button
                      onClick={() => resolveComplaint(cmp.id)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-medium cursor-pointer"
                    >
                      Hal qilindi
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              '',
              'searching',
              'accepted',
              'waiting',
              'in_progress',
              'completed',
              'cancelled',
            ].map((st) => (
              <button
                key={st || 'all'}
                onClick={() => setOrderFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer border transition ${
                  orderFilter === st
                    ? 'bg-amber-100 text-amber-900 border-amber-200'
                    : 'bg-white text-slate-600 border-slate-200/70 hover:bg-slate-100'
                }`}
              >
                {st || 'Barchasi'}
              </button>
            ))}
          </div>
          <div className="bg-white border border-slate-200/70 rounded-2xl overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200/70">
                <tr>
                  <th className="p-3">ID</th>
                  <th className="p-3">Yo‘nalish</th>
                  <th className="p-3">Mijoz / Haydovchi</th>
                  <th className="p-3">Narx</th>
                  <th className="p-3">Holat</th>
                  <th className="p-3">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70 transition">
                    <td className="p-3 font-mono text-slate-500">{o.id}</td>
                    <td className="p-3 font-medium text-slate-800">
                      {o.pickup_address} → {o.dropoff_address}
                    </td>
                    <td className="p-3 text-slate-600">
                      {o.customer_first_name} / {o.driver_first_name || '—'}
                    </td>
                    <td className="p-3 font-medium text-blue-600">
                      {formatSum(o.trip_final_price ?? o.estimated_price)}
                    </td>
                    <td className="p-3 uppercase font-medium text-slate-700">{o.status}</td>
                    <td className="p-3">
                      {!['completed', 'cancelled'].includes(o.status) && (
                        <button
                          onClick={() => cancelOrder(o.id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-medium cursor-pointer"
                        >
                          Bekor qilish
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

      {tab === 'tariffs' && (
        <div className="grid md:grid-cols-2 gap-4">
          {tariffs.map((tar, idx) => (
            <div
              key={tar.id}
              className="p-5 rounded-2xl bg-white border border-slate-200/70 shadow-xs space-y-3"
            >
              <div className="font-medium text-base text-blue-600">
                {tar.name} ({tar.zone})
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                {[
                  { key: 'base_fare', label: 'Boshlang‘ich narx (so‘m)' },
                  { key: 'per_km_rate', label: '1 km narxi (so‘m)' },
                  { key: 'min_fare', label: 'Minimal narx (so‘m)' },
                  { key: 'free_wait_seconds', label: 'Bepul kutish (soniya)' },
                  { key: 'wait_rate_per_min', label: 'Kutish narxi (/min)' },
                  { key: 'cancel_fee', label: 'Bekor qilish to‘lovi' },
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-slate-500 mb-1">{f.label}</label>
                    <input
                      type="number"
                      value={tar[f.key]}
                      onChange={(e) => {
                        const copy = [...tariffs];
                        copy[idx] = { ...tar, [f.key]: Number(e.target.value) };
                        setTariffs(copy);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-900"
                    />
                  </div>
                ))}
              </div>
              <button
                onClick={() => saveTariff(tar)}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-medium text-xs cursor-pointer transition"
              >
                Tarifni saqlash
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'cargo' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs">
            <h3 className="font-semibold text-sm text-slate-900">
              Yuk buyurtmalari ({cargoOrders.length})
            </h3>
            {cargoOrders.map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 text-xs space-y-1"
              >
                <div className="flex justify-between font-semibold">
                  <span>
                    {c.vehicle_name} • {c.cargo_type} ({c.weight_kg} kg)
                  </span>
                  <span className="text-blue-600">{formatSum(c.estimated_price)}</span>
                </div>
                <div className="text-slate-600">
                  {c.pickup_address} → {c.dropoff_address}
                </div>
                <div className="text-slate-500">
                  Mijoz: {c.customer_name} • Holat: <b className="uppercase">{c.status}</b>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs">
            <h3 className="font-semibold text-sm text-slate-900">Yuk transportlari tarifi</h3>
            {cargoVehicles.map((cv) => (
              <div
                key={cv.id}
                className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 text-xs flex justify-between items-center"
              >
                <div>
                  <div className="font-semibold text-slate-900">{cv.name}</div>
                  <div className="text-slate-500">Sig‘imi: {cv.capacity_kg} kg</div>
                </div>
                <div className="text-right font-medium text-blue-600">
                  {formatSum(cv.base_fare)} + {formatSum(cv.per_km_rate)}/km
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'settings' && settings && (
        <div className="bg-white border border-slate-200/70 rounded-lg p-5 max-w-2xl space-y-4 shadow-xs text-xs">
          <h3 className="font-semibold text-sm text-slate-900">
            Platforma va Bildirishnoma Sozlamalari (TZ 2.0)
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {[
              { key: 'sound_enabled', label: 'Buyurtma ovozi' },
              { key: 'vibration_enabled', label: 'Vibratsiya' },
              { key: 'chat_enabled', label: 'Mijoz-Haydovchi Chati' },
              { key: 'call_enabled', label: 'Yashirin Qo‘ng‘iroq' },
              { key: 'cargo_enabled', label: 'Yuk tashish xizmati' },
              { key: 'gps_calc_enabled', label: 'GPS masofa hisoblash' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200/70 cursor-pointer"
              >
                <span className="font-medium text-slate-700">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(settings[item.key])}
                  onChange={(e) =>
                    setSettings({ ...settings, [item.key]: e.target.checked ? 1 : 0 })
                  }
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 mb-1">Takroriy bildirishnoma (soniya)</label>
              <input
                type="number"
                value={settings.repeat_interval_sec}
                onChange={(e) =>
                  setSettings({ ...settings, repeat_interval_sec: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Yo‘nalish turi</label>
              <select
                value={settings.route_mode}
                onChange={(e) => setSettings({ ...settings, route_mode: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              >
                <option value="alternative">Asosiy + Muqobil</option>
                <option value="primary">Faqat asosiy</option>
              </select>
            </div>
          </div>

          <button
            onClick={async () => {
              const updated = await apiFetch('/api/admin/settings', {
                method: 'PUT',
                body: JSON.stringify(settings),
              });
              setSettings(updated);
            }}
            className="px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-medium cursor-pointer"
          >
            Sozlamalarni saqlash
          </button>

          {dispatchSettings && (
            <div className="pt-4 border-t border-slate-200/70 space-y-3">
              <div className="font-medium text-sm text-slate-900">
                Eng yaqin haydovchiga navbatli yuborish (Dispatch)
              </div>
              <div className="grid sm:grid-cols-4 gap-3 text-xs">
                {[
                  { key: 'first_driver_timeout_sec', label: '1-haydovchi javob vaqti (s)' },
                  { key: 'next_driver_interval_sec', label: 'Keyingi haydovchi oralig‘i (s)' },
                  { key: 'first_radius_km', label: '1-chaqiruv radiusi (km)' },
                  { key: 'next_radius_km', label: 'Keyingi radius (km)' },
                  { key: 'batch_size', label: 'Bir vaqtda haydovchi soni' },
                  { key: 'max_search_sec', label: 'Maksimal qidiruv (s)' },
                  { key: 'gps_freshness_sec', label: 'GPS yangilik chegarasi (s)' },
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-slate-500 mb-1">{f.label}</label>
                    <input
                      type="number"
                      value={dispatchSettings[f.key]}
                      onChange={(e) =>
                        setDispatchSettings({
                          ...dispatchSettings,
                          [f.key]: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                    />
                  </div>
                ))}
                <div>
                  <label className="block text-slate-500 mb-1">Saralash mezoni</label>
                  <select
                    value={dispatchSettings.sort_by}
                    onChange={(e) =>
                      setDispatchSettings({ ...dispatchSettings, sort_by: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                  >
                    <option value="road_distance">Avtomobil yo‘li masofasi</option>
                    <option value="eta">Yetib borish vaqti (ETA)</option>
                  </select>
                </div>
              </div>
              <button
                onClick={async () => {
                  const updated = await apiFetch('/api/admin/dispatch-settings', {
                    method: 'PUT',
                    body: JSON.stringify(dispatchSettings),
                  });
                  setDispatchSettings(updated);
                }}
                className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer"
              >
                Dispatch sozlamalarini saqlash
              </button>
            </div>
          )}

          {branding && (
            <div className="pt-4 border-t border-slate-200/70 space-y-3">
              <div className="font-medium text-sm text-slate-900">
                Brending va logotiplar (Admin / Mijoz / Haydovchi)
              </div>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                {[
                  { key: 'primary_logo_url', label: 'Asosiy logo URL' },
                  { key: 'customer_logo_url', label: 'Mijoz APK logotipi URL' },
                  { key: 'driver_logo_url', label: 'Haydovchi APK logotipi URL' },
                  { key: 'admin_logo_url', label: 'Admin panel logotipi URL' },
                  { key: 'favicon_url', label: 'Favicon URL' },
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-slate-500 mb-1">{f.label}</label>
                    <input
                      value={branding[f.key] || ''}
                      onChange={(e) => setBranding({ ...branding, [f.key]: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                    />
                  </div>
                ))}
              </div>
              <button
                onClick={async () => {
                  const updated = await apiFetch('/api/catalog/admin/branding', {
                    method: 'PUT',
                    body: JSON.stringify(branding),
                  });
                  setBranding(updated);
                }}
                className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer"
              >
                Brendingni saqlash
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'reports' && reports && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="font-medium text-sm text-slate-900">Kunlik tushum dinamikasi</h3>
            <button
              onClick={downloadCsv}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-medium text-xs flex items-center gap-2 cursor-pointer transition shadow-xs"
            >
              <RiDownload2Fill className="h-4 w-4" /> Excel / CSV yuklab olish
            </button>
          </div>

          {reports.daily?.length > 0 && (
            <div className="p-5 rounded-2xl bg-white border border-slate-200/70 shadow-xs space-y-3">
              {reports.daily.map((d: any) => {
                const maxRev = Math.max(...reports.daily.map((x: any) => x.revenue || 1), 1);
                const pct = Math.max(8, Math.round((d.revenue / maxRev) * 100));
                return (
                  <div key={d.period} className="space-y-1 text-xs">
                    <div className="flex justify-between font-semibold text-slate-700">
                      <span>
                        {d.period} ({d.trips} safar)
                      </span>
                      <span className="text-blue-600 font-medium">{formatSum(d.revenue)}</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-white border border-slate-200/70 shadow-xs space-y-2">
              <h4 className="font-medium text-sm text-slate-900">Eng faol haydovchilar</h4>
              {reports.topDrivers.map((d: any) => (
                <div
                  key={d.id}
                  className="flex justify-between text-xs p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                >
                  <span className="font-medium text-slate-700">
                    {d.first_name} {d.last_name} ({d.total_trips} safar)
                  </span>
                  <span className="font-medium text-emerald-600">
                    {formatSum(d.total_earnings)}
                  </span>
                </div>
              ))}
            </div>
            <div className="p-4 rounded-2xl bg-white border border-slate-200/70 shadow-xs space-y-2">
              <h4 className="font-medium text-sm text-slate-900">Administrator Audit Jurnali</h4>
              {logs.slice(0, 8).map((l: any) => (
                <div
                  key={l.id}
                  className="flex justify-between text-xs p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                >
                  <span className="text-slate-700">
                    <b>{l.action}</b> • {l.target_type}:{l.target_id}
                  </span>
                  <span className="text-slate-500">{l.first_name}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
