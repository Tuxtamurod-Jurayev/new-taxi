import { useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import { apiFetch, formatSum } from '../lib/api';
import { playOrderAlert } from '../lib/sound';
import { Lang, T } from '../i18n/translations';
import { MIcon } from './MIcon';
import { DriverFinancePanel } from './DriverFinancePanel';
import { OrderChatPanel } from './OrderChatPanel';
import { TaxiMap } from './TaxiMap';

interface DriverDashboardProps {
  lang: Lang;
  currentUserId: string;
  socket: Socket | null;
  onLogout?: () => void;
}

export function DriverDashboard({
  lang,
  currentUserId,
  socket,
  onLogout,
}: DriverDashboardProps) {
  const t = T[lang];
  const [view, setView] = useState<'home' | 'orders' | 'tariffs' | 'history' | 'vehicle' | 'cargo' | 'finance'>('home');
  const [stats, setStats] = useState<any | null>(null);
  const [walletData, setWalletData] = useState<any | null>(null);
  const [tariffs, setTariffs] = useState<any[]>([]);
  const [availableOrders, setAvailableOrders] = useState<any[]>([]);
  const [availableCargo, setAvailableCargo] = useState<any[]>([]);
  const [myCargo, setMyCargo] = useState<any[]>([]);
  const [incomingAlert, setIncomingAlert] = useState<any | null>(null);
  const [settings, setSettings] = useState<any>({
    sound_enabled: 1,
    vibration_enabled: 1,
    repeat_interval_sec: 8,
  });
  const [myOrders, setMyOrders] = useState<any[]>([]);
  const [activeOrder, setActiveOrder] = useState<any | null>(null);
  const [driverPos, setDriverPos] = useState<{ lat: number; lng: number }>({
    lat: 41.3111,
    lng: 69.2797,
  });
  const [waitCountdown, setWaitCountdown] = useState<number>(60);
  const [paidWaitInfo, setPaidWaitInfo] = useState<{ minutes: number; charge: number }>({
    minutes: 0,
    charge: 0,
  });
  const [tripElapsedSec, setTripElapsedSec] = useState<number>(0);
  const [liveMeter, setLiveMeter] = useState<{
    distanceKm: number;
    currentPrice: number;
    durationSeconds: number;
  } | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);
  const [gpsLive, setGpsLive] = useState(false);
  const [vehicleForm, setVehicleForm] = useState({
    brand: '',
    model: '',
    plate_number: '',
    color: '',
  });
  const [vehicleSaved, setVehicleSaved] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<
    Array<{ lat: number; lng: number; accuracy: number; recordedAt: string }>
  >(() => {
    try {
      const saved = localStorage.getItem('yagona_offline_gps_queue');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [error, setError] = useState<string | null>(null);
  const lastGpsSentRef = useRef(0);

  async function loadDriverData() {
    try {
      const [st, avail, mine, tar, crgAvail, crgMine, cfg, wal] = await Promise.all([
        apiFetch('/api/driver/stats'),
        apiFetch('/api/orders/available'),
        apiFetch('/api/orders/my'),
        apiFetch('/api/orders/tariffs'),
        apiFetch('/api/cargo/available'),
        apiFetch('/api/cargo/my'),
        apiFetch('/api/orders/settings'),
        apiFetch('/api/finance/wallet'),
      ]);
      setStats(st);
      setWalletData(wal);
      setVehicleForm({
        brand: st.brand || '',
        model: st.model || '',
        plate_number: st.plate_number || '',
        color: st.color || '',
      });
      setAvailableOrders(avail);
      setMyOrders(mine);
      setTariffs(tar);
      setAvailableCargo(crgAvail);
      setMyCargo(crgMine);
      if (cfg) setSettings(cfg);
      if (st.lat && st.lng) setDriverPos({ lat: st.lat, lng: st.lng });
      const active = mine.find(
        (o: any) => !['completed', 'cancelled'].includes(o.status),
      );
      setActiveOrder(active || null);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadDriverData();
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onNewOrder = (ord: any) => {
      setAvailableOrders((prev) =>
        prev.some((p) => p.id === ord.id) ? prev : [ord, ...prev],
      );
      setIncomingAlert(ord);
      playOrderAlert(Boolean(settings.sound_enabled), Boolean(settings.vibration_enabled));
    };
    const onOrderClosed = ({ orderId }: { orderId: string }) => {
      setAvailableOrders((prev) => prev.filter((o) => o.id !== orderId));
      setIncomingAlert((prev: any) => (prev?.id === orderId ? null : prev));
    };
    const onCargoNew = (crg: any) => {
      setAvailableCargo((prev) => (prev.some((c) => c.id === crg.id) ? prev : [crg, ...prev]));
      playOrderAlert(Boolean(settings.sound_enabled), Boolean(settings.vibration_enabled));
    };
    const onCargoClosed = ({ cargoId }: { cargoId: string }) => {
      setAvailableCargo((prev) => prev.filter((c) => c.id !== cargoId));
    };
    const onOrderUpdated = (ord: any) => {
      setMyOrders((prev) =>
        prev.some((p) => p.id === ord.id)
          ? prev.map((p) => (p.id === ord.id ? ord : p))
          : [ord, ...prev],
      );
      setActiveOrder((prev: any) => {
        if (prev && prev.id === ord.id) return ord;
        return prev;
      });
    };
    const onTripMeter = (payload: any) => {
      setLiveMeter(payload);
    };

    const onWalletUpdated = (wal: any) => {
      setWalletData(wal);
    };

    socket.on('order:new', onNewOrder);
    socket.on('order:closed', onOrderClosed);
    socket.on('order:updated', onOrderUpdated);
    socket.on('trip:meter', onTripMeter);
    socket.on('cargo:new', onCargoNew);
    socket.on('cargo:closed', onCargoClosed);
    socket.on('wallet:updated', onWalletUpdated);
    return () => {
      socket.off('order:new', onNewOrder);
      socket.off('order:closed', onOrderClosed);
      socket.off('order:updated', onOrderUpdated);
      socket.off('trip:meter', onTripMeter);
      socket.off('cargo:new', onCargoNew);
      socket.off('cargo:closed', onCargoClosed);
      socket.off('wallet:updated', onWalletUpdated);
    };
  }, [socket, settings.sound_enabled, settings.vibration_enabled]);

  // Repeat sound & vibration alert until accepted, dismissed, or closed
  useEffect(() => {
    if (!incomingAlert || !isOnline || activeOrder) return;
    const sec = Math.max(4, Number(settings.repeat_interval_sec || 8));
    const timer = setInterval(() => {
      playOrderAlert(Boolean(settings.sound_enabled), Boolean(settings.vibration_enabled));
    }, sec * 1000);
    return () => clearInterval(timer);
  }, [incomingAlert, activeOrder, settings]);

  useEffect(() => {
    try {
      localStorage.setItem('yagona_offline_gps_queue', JSON.stringify(offlineQueue));
    } catch {
      // ignore
    }
  }, [offlineQueue]);

  useEffect(() => {
    if (!stats?.is_online || !navigator.geolocation) {
      setGpsLive(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        setGpsLive(true);
        const now = Date.now();
        if (now - lastGpsSentRef.current < 4000) return;
        lastGpsSentRef.current = now;

        const point = {
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
          accuracy: Math.round(pos.coords.accuracy || 10),
          recordedAt: new Date().toISOString(),
        };
        setDriverPos({ lat: point.lat, lng: point.lng });

        if (offlineMode || !navigator.onLine) {
          setOfflineQueue((q) => [...q, point]);
          return;
        }

        try {
          await apiFetch('/api/driver/location', {
            method: 'POST',
            body: JSON.stringify(point),
          });
          if (activeOrder?.status === 'in_progress' && activeOrder.trip_id) {
            const res = await apiFetch(
              `/api/orders/trips/${activeOrder.trip_id}/locations/sync`,
              {
                method: 'POST',
                body: JSON.stringify({ points: [point] }),
              },
            );
            setLiveMeter({
              distanceKm: res.distanceKm,
              currentPrice: res.currentPrice,
              durationSeconds: res.durationSeconds,
            });
          }
        } catch {
          setOfflineQueue((q) => [...q, point]);
        }
      },
      () => setGpsLive(false),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [stats?.is_online, offlineMode, activeOrder?.status, activeOrder?.trip_id]);

  useEffect(() => {
    const onOnline = () => {
      if (offlineQueue.length > 0 && activeOrder?.trip_id && !offlineMode) {
        syncOfflinePoints();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [offlineQueue.length, activeOrder?.trip_id, offlineMode]);

  useEffect(() => {
    if (!activeOrder || !['arrived', 'waiting'].includes(activeOrder.status)) return;
    const interval = setInterval(() => {
      const arrivedMs = activeOrder.arrived_at ? Date.parse(activeOrder.arrived_at) : Date.now();
      const freeSec = activeOrder.tariff_snapshot?.free_wait_seconds ?? 60;
      const ratePerMin = activeOrder.tariff_snapshot?.wait_rate_per_min ?? 500;
      const elapsedSec = Math.max(0, Math.floor((Date.now() - arrivedMs) / 1000));
      const freeRem = Math.max(0, freeSec - elapsedSec);
      setWaitCountdown(freeRem);
      const billableSec = Math.max(0, elapsedSec - freeSec);
      const paidMin = billableSec > 0 && ratePerMin > 0 ? Math.ceil(billableSec / 60) : 0;
      setPaidWaitInfo({ minutes: paidMin, charge: paidMin * ratePerMin });
    }, 1000);
    return () => clearInterval(interval);
  }, [activeOrder]);

  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'in_progress') {
      setTripElapsedSec(0);
      return;
    }
    const startMs = activeOrder.trip_started_at
      ? Date.parse(activeOrder.trip_started_at)
      : Date.now();
    const update = () => {
      setTripElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [activeOrder?.id, activeOrder?.status, activeOrder?.trip_started_at]);

  async function toggleOnline() {
    if (!stats) return;
    setError(null);
    try {
      const res = await apiFetch('/api/driver/toggle-online', {
        method: 'POST',
        body: JSON.stringify({ isOnline: !stats.is_online }),
      });
      setStats({ ...stats, is_online: res.is_online });
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function saveVehicle(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setVehicleSaved(false);
    try {
      const updated = await apiFetch('/api/driver/vehicle', {
        method: 'PUT',
        body: JSON.stringify(vehicleForm),
      });
      setStats(updated);
      setVehicleSaved(true);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function acceptOrder(orderId: string) {
    setError(null);
    try {
      const ord = await apiFetch(`/api/orders/${orderId}/accept`, { method: 'POST' });
      setActiveOrder(ord);
      setIncomingAlert(null);
      setAvailableOrders((prev) => prev.filter((o) => o.id !== orderId));
      setLiveMeter(null);
    } catch (e: any) {
      setError(e.message);
      setIncomingAlert(null);
      setAvailableOrders((prev) => prev.filter((o) => o.id !== orderId));
    }
  }

  async function updateStatus(status: string) {
    if (!activeOrder) return;
    setError(null);
    try {
      const ord = await apiFetch(`/api/orders/${activeOrder.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, lat: driverPos.lat, lng: driverPos.lng }),
      });
      setActiveOrder(ord);
      if (status === 'completed') {
        loadDriverData();
      }
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function simulateApproachStep() {
    if (!activeOrder) return;
    // Move 30% closer to customer pickup
    const nextLat = Number(
      (driverPos.lat + (activeOrder.pickup_lat - driverPos.lat) * 0.35).toFixed(5),
    );
    const nextLng = Number(
      (driverPos.lng + (activeOrder.pickup_lng - driverPos.lng) * 0.35).toFixed(5),
    );
    setDriverPos({ lat: nextLat, lng: nextLng });
    await apiFetch('/api/driver/location', {
      method: 'POST',
      body: JSON.stringify({ lat: nextLat, lng: nextLng, accuracy: 8 }),
    });
  }

  async function simulateGpsStep() {
    if (!activeOrder) return;
    const nextLat = Number((driverPos.lat + 0.0022).toFixed(5));
    const nextLng = Number((driverPos.lng + 0.0025).toFixed(5));
    setDriverPos({ lat: nextLat, lng: nextLng });

    const point = {
      lat: nextLat,
      lng: nextLng,
      accuracy: 8,
      recordedAt: new Date().toISOString(),
    };

    if (offlineMode) {
      setOfflineQueue((q) => [...q, point]);
      return;
    }

    await apiFetch('/api/driver/location', {
      method: 'POST',
      body: JSON.stringify(point),
    });

    if (activeOrder.status === 'in_progress' && activeOrder.trip_id) {
      const res = await apiFetch(
        `/api/orders/trips/${activeOrder.trip_id}/locations/sync`,
        {
          method: 'POST',
          body: JSON.stringify({ points: [point] }),
        },
      );
      setLiveMeter({
        distanceKm: res.distanceKm,
        currentPrice: res.currentPrice,
        durationSeconds: res.durationSeconds,
      });
    }
  }

  async function syncOfflinePoints() {
    if (!activeOrder?.trip_id || offlineQueue.length === 0) return;
    const res = await apiFetch(
      `/api/orders/trips/${activeOrder.trip_id}/locations/sync`,
      {
        method: 'POST',
        body: JSON.stringify({ points: offlineQueue }),
      },
    );
    setLiveMeter({
      distanceKm: res.distanceKm,
      currentPrice: res.currentPrice,
      durationSeconds: res.durationSeconds,
    });
    setOfflineQueue([]);
    setOfflineMode(false);
  }

  async function confirmCash() {
    if (!activeOrder) return;
    const ord = await apiFetch(`/api/orders/${activeOrder.id}/pay`, {
      method: 'POST',
      body: JSON.stringify({ method: 'cash' }),
    });
    setActiveOrder(null);
    setMyOrders((prev) => prev.map((p) => (p.id === ord.id ? ord : p)));
    loadDriverData();
  }

  const isOnline = Boolean(stats?.is_online);

  return (
    <div className="h-[calc(100vh-64px)] bg-slate-50 text-slate-800 flex flex-col lg:flex-row">
      <aside className="w-full lg:w-[440px] bg-slate-50 border-r border-slate-200/70 p-4 space-y-3 overflow-y-auto custom-scrollbar">
        {/* Top Bar */}
        <div className="bg-white rounded-lg p-2.5 shadow-xs border border-slate-200/70 flex items-center justify-between">
          <button
            onClick={() => setView('home')}
            className="h-9 w-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/70 flex items-center justify-center cursor-pointer transition"
            title="Bosh menyu"
          >
            <MIcon name="menu" />
          </button>

          <div
            className={`px-3.5 py-1.5 rounded-lg font-medium text-xs flex items-center gap-2 ${
              isOnline
                ? 'bg-blue-500 text-white'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                isOnline ? 'bg-white animate-pulse' : 'bg-slate-400'
              }`}
            />
            <span>{isOnline ? 'Linyada (Admin)' : 'Linyada emas'}</span>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`h-3 w-3 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-rose-500'}`}
              title={isOnline ? t.online : t.offline}
            />
            <a
              href="tel:+998712000000"
              className="h-9 w-9 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200/70 flex items-center justify-center transition"
              title="Dispetcher"
            >
              <MIcon name="support_agent" />
            </a>
          </div>
        </div>

        {stats?.verification_status !== 'approved' && stats && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
            <MIcon name="warning" className="text-[18px] text-amber-600 shrink-0" />
            <span>
              Hujjatlaringiz holati: <b className="uppercase">{stats.verification_status}</b>.
            </span>
          </div>
        )}

        {walletData && !walletData.can_accept_orders && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs space-y-1.5">
            <div className="font-medium">
              Hisobingizda mablag&apos; yetarli emas. Buyurtmalarni qabul qilish uchun
              balansingizni to&apos;ldiring.
            </div>
            <button
              onClick={() => setView('finance')}
              className="px-3 py-1 rounded bg-rose-600 text-white text-[11px] font-medium cursor-pointer"
            >
              Hisobni to‘ldirish
            </button>
          </div>
        )}

        {walletData?.low_balance_warning && (
          <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
            Ogohlantirish: Balansingiz minimal chegaraga ({formatSum(walletData.settings?.minimum_balance)}) yaqinlashmoqda.
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
            {error}
          </div>
        )}

        {incomingAlert && isOnline && !activeOrder && (
          <div className="p-4 rounded-lg bg-amber-50 border-2 border-amber-400 shadow-md space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-amber-800 flex items-center gap-1.5">
                <MIcon name="notifications_active" className="text-[18px] animate-bounce" />
                YANGI TAKSI BUYURTMASI
              </span>
              <span className="text-xs font-semibold text-blue-700">
                {formatSum(incomingAlert.estimated_price)}
              </span>
            </div>
            <div className="text-xs space-y-1 text-slate-700">
              <div>
                <b className="text-emerald-700">A:</b> {incomingAlert.pickup_address}
              </div>
              <div>
                <b className="text-blue-700">B:</b> {incomingAlert.dropoff_address}
              </div>
              <div className="text-slate-500">
                {incomingAlert.estimated_distance_km} km • ★ {incomingAlert.customer_rating}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setIncomingAlert(null)}
                className="py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-medium cursor-pointer"
              >
                RAD ETISH
              </button>
              <button
                onClick={() => acceptOrder(incomingAlert.id)}
                className="py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                QABUL QILISH
              </button>
            </div>
          </div>
        )}

        {/* Active Order Workflow */}
        {activeOrder ? (
          <div className="p-4 rounded-lg bg-white border border-blue-300 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-blue-600">
                {t.activeOrder} • {activeOrder.id}
              </span>
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-medium">
                {activeOrder.status}
              </span>
            </div>

            <div className="text-xs space-y-1.5 bg-slate-50 p-3 rounded-lg border border-slate-200/70">
              <div>
                <span className="text-emerald-600 font-semibold">A:</span>{' '}
                {activeOrder.pickup_address}
              </div>
              <div>
                <span className="text-blue-600 font-semibold">B:</span>{' '}
                {activeOrder.dropoff_address}
              </div>
              <div className="text-slate-500 pt-1">
                Mijoz: {activeOrder.customer_first_name} ({activeOrder.customer_phone})
              </div>
            </div>

            {['accepted', 'arriving'].includes(activeOrder.status) && (
              <div className="space-y-2">
                <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-xs">
                  {t.driverAcceptedNote}
                </div>
                <button
                  onClick={simulateApproachStep}
                  className="w-full py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MIcon name="near_me" className="text-[16px] text-blue-600" />
                  Mijoz tomon harakat (Sim)
                </button>
                <button
                  onClick={() => updateStatus('arrived')}
                  className="w-full py-3 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-semibold text-sm cursor-pointer"
                >
                  {t.arrivedBtn}
                </button>
              </div>
            )}

            {['arrived', 'waiting'].includes(activeOrder.status) && (
              <div className="space-y-2">
                {waitCountdown > 0 ? (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium">
                      <MIcon name="schedule" className="text-[16px]" /> Bepul kutish
                    </span>
                    <span className="font-mono font-semibold text-base">{waitCountdown}s</span>
                  </div>
                ) : (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium">
                      <MIcon name="timer" className="text-[16px]" /> Pullik kutish ({paidWaitInfo.minutes} daq)
                    </span>
                    <span className="font-semibold text-sm">{formatSum(paidWaitInfo.charge)}</span>
                  </div>
                )}
                <button
                  onClick={() => updateStatus('in_progress')}
                  className="w-full py-3 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-sm cursor-pointer"
                >
                  {t.startTripBtn}
                </button>
              </div>
            )}

            {['arrived', 'waiting', 'in_progress'].includes(activeOrder.status) && (
              <OrderChatPanel
                orderId={activeOrder.id}
                currentUserId={currentUserId}
                socket={socket}
              />
            )}

            {activeOrder.status === 'in_progress' && (
              <div className="space-y-3">
                <div className="p-3.5 rounded-lg bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <div className="text-[11px] text-emerald-400 font-medium">{t.taximeter}</div>
                    <div className="text-xl font-semibold">
                      {formatSum(
                        liveMeter?.currentPrice ??
                          activeOrder.trip_final_price ??
                          activeOrder.tariff_snapshot?.base_fare ??
                          5000,
                      )}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-medium text-emerald-400">
                      {(liveMeter?.distanceKm ?? activeOrder.trip_distance_km ?? 0).toFixed(2)} km
                    </div>
                    <div className="text-slate-300 font-mono font-medium">
                      {String(Math.floor(tripElapsedSec / 60)).padStart(2, '0')}:
                      {String(tripElapsedSec % 60).padStart(2, '0')}
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <button
                      onClick={() => setOfflineMode(!offlineMode)}
                      className={`px-2.5 py-1 rounded flex items-center gap-1 font-medium cursor-pointer ${
                        offlineMode
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      <MIcon name={offlineMode ? 'wifi_off' : 'wifi'} className="text-[15px]" />
                      {offlineMode ? 'Internet uzilgan (Sim)' : 'Internet faol'}
                    </button>
                    {offlineQueue.length > 0 && (
                      <button
                        onClick={syncOfflinePoints}
                        className="px-2.5 py-1 rounded bg-amber-400 text-slate-900 font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <MIcon name="sync" className="text-[15px]" />
                        {t.syncOffline} ({offlineQueue.length})
                      </button>
                    )}
                  </div>
                  <button
                    onClick={simulateGpsStep}
                    className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MIcon name="navigation" className="text-[16px]" />
                    GPS yurishni simulyatsiya qilish (+350m)
                  </button>
                </div>

                <button
                  onClick={() => updateStatus('completed')}
                  className="w-full py-3 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-semibold text-sm cursor-pointer"
                >
                  {t.finishTripBtn}
                </button>
              </div>
            )}

            {activeOrder.status === 'completed' && (
              <div className="space-y-2">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 flex justify-between text-sm font-medium">
                  <span>Yakuniy to‘lov:</span>
                  <span className="text-blue-600 font-semibold">
                    {formatSum(activeOrder.payment_amount ?? activeOrder.trip_final_price)}
                  </span>
                </div>
                {activeOrder.payment_status !== 'paid' ? (
                  <button
                    onClick={confirmCash}
                    className="w-full py-3 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-sm cursor-pointer"
                  >
                    {t.confirmCashBtn}
                  </button>
                ) : (
                  <button
                    onClick={() => setActiveOrder(null)}
                    className="w-full py-2.5 rounded-lg bg-blue-600 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MIcon name="check_circle" className="text-[16px]" />
                    Bosh sahifaga qaytish
                  </button>
                )}
              </div>
            )}
          </div>
        ) : view === 'home' ? (
          <div className="space-y-3">
            {/* Live incoming orders preview right on Home so all drivers see it immediately */}
            {stats?.service_type !== 'cargo' && availableOrders.length > 0 && isOnline && (
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-blue-800">
                  <span className="flex items-center gap-1.5">
                    <MIcon name="notifications_active" className="text-[16px]" />
                    Yangi buyurtma! ({availableOrders.length})
                  </span>
                  <button
                    onClick={() => setView('orders')}
                    className="underline cursor-pointer"
                  >
                    Barchasi
                  </button>
                </div>
                <div className="text-xs text-slate-700">
                  {availableOrders[0].pickup_address} → {availableOrders[0].dropoff_address} •{' '}
                  <b>{formatSum(availableOrders[0].estimated_price)}</b>
                </div>
                <button
                  onClick={() => acceptOrder(availableOrders[0].id)}
                  className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  {t.acceptOrderBtn}
                </button>
              </div>
            )}

            {stats?.service_type !== 'cargo' ? (
              <button
                onClick={() => setView('orders')}
                className={`w-full py-7 rounded-lg shadow-xs font-medium text-lg flex items-center justify-center gap-2.5 transition cursor-pointer ${
                  isOnline
                    ? 'bg-blue-500 hover:bg-blue-600 text-white'
                    : 'bg-slate-400 hover:bg-slate-500 text-white'
                }`}
              >
                <MIcon name="format_list_bulleted" className="text-[22px]" />
                Buyurtmalar ({availableOrders.length})
              </button>
            ) : (
              <button
                onClick={() => setView('cargo')}
                className={`w-full py-7 rounded-lg shadow-xs font-medium text-lg flex items-center justify-center gap-2.5 transition cursor-pointer ${
                  isOnline
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-slate-400 hover:bg-slate-500 text-white'
                }`}
              >
                <MIcon name="local_shipping" className="text-[22px]" />
                Yuk buyurtmalari ({availableCargo.length})
              </button>
            )}

            <div className="grid grid-cols-2 gap-3">
              {stats?.service_type === 'cargo' ? (
                <button
                  onClick={() => setView('cargo')}
                  className="bg-white hover:bg-slate-50 rounded-lg p-4 shadow-xs border border-slate-200/70 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <MIcon name="local_shipping" className="text-[22px] text-emerald-600" />
                  <span className="font-medium text-sm text-slate-700">
                    Yuk ({availableCargo.length})
                  </span>
                </button>
              ) : (
                <button
                  onClick={() => setView('tariffs')}
                  className="bg-white hover:bg-slate-50 rounded-lg p-4 shadow-xs border border-slate-200/70 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <MIcon name="tune" className="text-[22px] text-blue-500" />
                  <span className="font-medium text-sm text-slate-700">Tariflar</span>
                </button>
              )}
              <button
                onClick={() => {
                  setVehicleSaved(false);
                  setView('vehicle');
                }}
                className="bg-white hover:bg-slate-50 rounded-lg p-4 shadow-xs border border-slate-200/70 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition"
              >
                <MIcon name="directions_car" className="text-[22px] text-amber-500" />
                <span className="font-medium text-xs text-slate-700 text-center">
                  {stats?.brand} {stats?.model} (Tahrirlash)
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <button
                onClick={() => setView('tariffs')}
                className="bg-white hover:bg-slate-50 rounded-lg p-3 shadow-xs border border-slate-200/70 flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <MIcon name="tune" className="text-[18px] text-blue-500" />
                <span className="font-medium text-xs text-slate-700">Tariflarni ko‘rish</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setView('finance')}
              className="w-full text-left bg-amber-300/90 hover:bg-amber-300 border border-amber-300 rounded-lg p-4 shadow-xs flex items-center justify-between gap-3.5 text-slate-900 cursor-pointer transition"
            >
              <div className="flex items-center gap-3.5">
                <div className="h-11 w-11 rounded-lg bg-amber-200/80 flex items-center justify-center shrink-0">
                  <MIcon name="account_balance_wallet" className="text-[24px] text-amber-900" />
                </div>
                <div>
                  <div className="text-xs font-normal text-amber-950/80">
                    Balans (Mavjud: {formatSum(walletData?.wallet?.available_balance ?? 0)})
                  </div>
                  <div className="text-xl font-medium tracking-tight">
                    {new Intl.NumberFormat('uz-UZ').format(walletData?.wallet?.balance ?? 0)} UZS
                  </div>
                </div>
              </div>
              <MIcon name="chevron_right" className="text-[20px] text-amber-900" />
            </button>

            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setView('history')}
                className="bg-white hover:bg-slate-50 rounded-lg p-4 shadow-xs border border-slate-200/70 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition"
              >
                <MIcon name="history" className="text-[22px] text-blue-500" />
                <span className="font-medium text-sm text-slate-700">Tarix</span>
              </button>
              <button
                onClick={onLogout}
                className="bg-rose-500 hover:bg-rose-600 text-white rounded-lg p-4 shadow-xs flex flex-col items-center justify-center gap-1.5 cursor-pointer transition"
              >
                <MIcon name="power_settings_new" className="text-[22px]" />
                <span className="font-medium text-sm">Chiqish</span>
              </button>
            </div>

            {stats && (
              <div className="bg-white rounded-lg p-3 border border-slate-200/70 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">
                  {stats.plate_number} • {stats.total_trips} ta safar
                </span>
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${
                      gpsLive ? 'text-emerald-600' : 'text-slate-400'
                    }`}
                  >
                    <MIcon name="my_location" className="text-[15px]" />
                    {gpsLive ? t.gpsActive : 'GPS'}
                  </span>
                  <span className="font-medium text-amber-600 flex items-center gap-1">
                    <MIcon name="star" filled className="text-[16px] text-amber-400" />
                    {stats.rating}
                  </span>
                </div>
              </div>
            )}
          </div>
        ) : view === 'finance' && walletData ? (
          <DriverFinancePanel
            walletData={walletData}
            onBack={() => setView('home')}
            onUpdated={(wal) => {
              setWalletData(wal);
              loadDriverData();
            }}
          />
        ) : view === 'vehicle' ? (
          <form
            onSubmit={saveVehicle}
            className="bg-white rounded-lg p-4 border border-slate-200/70 shadow-xs space-y-3"
          >
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setView('home')}
                className="text-xs font-medium text-blue-600 hover:underline cursor-pointer flex items-center gap-1"
              >
                <MIcon name="arrow_back" className="text-[16px]" /> Orqaga
              </button>
              <span className="text-xs font-semibold text-slate-800">
                Avtomobilni tahrirlash
              </span>
            </div>
            {vehicleSaved && (
              <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs">
                Avtomobil ma&apos;lumotlari yangilandi!
              </div>
            )}
            <div className="space-y-2 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Marka</label>
                <input
                  value={vehicleForm.brand}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, brand: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Model</label>
                <input
                  value={vehicleForm.model}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, model: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Davlat raqami</label>
                <input
                  value={vehicleForm.plate_number}
                  onChange={(e) =>
                    setVehicleForm({ ...vehicleForm, plate_number: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Rangi</label>
                <input
                  value={vehicleForm.color}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, color: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                  required
                />
              </div>
            </div>
            <button className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs cursor-pointer">
              Saqlash
            </button>
          </form>
        ) : view === 'orders' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <button
                onClick={() => setView('home')}
                className="text-xs font-medium text-blue-600 hover:underline cursor-pointer flex items-center gap-1"
              >
                <MIcon name="arrow_back" className="text-[16px]" /> Orqaga
              </button>
              <span className="text-xs font-medium text-slate-500">
                Yangi buyurtmalar ({availableOrders.length})
              </span>
              <button
                onClick={loadDriverData}
                className="text-xs font-medium text-blue-600 cursor-pointer"
              >
                Yangilash
              </button>
            </div>

            {availableOrders.length === 0 ? (
              <div className="p-6 rounded-lg bg-white border border-slate-200/70 text-center text-xs text-slate-500">
                Hozircha yangi buyurtmalar yo‘q.
              </div>
            ) : (
              availableOrders.map((o) => (
                <div
                  key={o.id}
                  className="p-4 rounded-lg bg-white border border-slate-200/70 shadow-xs space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-base text-blue-600">
                      {formatSum(o.estimated_price)}
                    </span>
                    <span className="text-xs text-slate-500 font-medium">
                      {o.estimated_distance_km} km • ★ {o.customer_rating}
                    </span>
                  </div>
                  <div className="text-xs space-y-1">
                    <div>
                      <span className="text-emerald-600 font-semibold">A:</span> {o.pickup_address}
                    </div>
                    <div>
                      <span className="text-blue-600 font-semibold">B:</span> {o.dropoff_address}
                    </div>
                  </div>
                  <button
                    onClick={() => acceptOrder(o.id)}
                    className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm cursor-pointer"
                  >
                    {t.acceptOrderBtn}
                  </button>
                </div>
              ))
            )}
          </div>
        ) : view === 'cargo' ? (
          <div className="space-y-3">
            <button
              onClick={() => setView('home')}
              className="text-xs font-medium text-blue-600 hover:underline cursor-pointer flex items-center gap-1"
            >
              <MIcon name="arrow_back" className="text-[16px]" /> Orqaga
            </button>
            <div className="text-xs font-medium text-slate-500 uppercase">
              Mavjud yuk buyurtmalari ({availableCargo.length})
            </div>
            {availableCargo.map((c) => (
              <div
                key={c.id}
                className="p-3.5 rounded-lg bg-white border border-slate-200/70 space-y-2 text-xs"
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
                <button
                  onClick={async () => {
                    await apiFetch(`/api/cargo/${c.id}/accept`, { method: 'POST' });
                    loadDriverData();
                  }}
                  className="w-full py-2 rounded-lg bg-blue-600 text-white font-medium cursor-pointer"
                >
                  Yukni qabul qilish
                </button>
              </div>
            ))}
            {myCargo.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <div className="text-xs font-medium text-slate-500 uppercase">Mening yuklarim</div>
                {myCargo.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-lg bg-white border border-slate-200/70 space-y-2 text-xs"
                  >
                    <div className="flex justify-between font-semibold">
                      <span>{c.cargo_type}</span>
                      <span className="text-emerald-700 uppercase">{c.status}</span>
                    </div>
                    {c.status !== 'delivered' && (
                      <div className="flex gap-1.5">
                        {['arrived', 'loading', 'in_transit', 'delivered'].map((st) => (
                          <button
                            key={st}
                            onClick={async () => {
                              await apiFetch(`/api/cargo/${c.id}/status`, {
                                method: 'POST',
                                body: JSON.stringify({ status: st }),
                              });
                              loadDriverData();
                            }}
                            className="px-2 py-1 rounded bg-slate-100 hover:bg-blue-50 text-[11px] font-medium cursor-pointer"
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : view === 'tariffs' ? (
          <div className="space-y-3">
            <button
              onClick={() => setView('home')}
              className="text-xs font-medium text-blue-600 hover:underline cursor-pointer flex items-center gap-1"
            >
              <MIcon name="arrow_back" className="text-[16px]" /> Orqaga
            </button>
            {tariffs.map((tar) => (
              <div
                key={tar.id}
                className="p-4 rounded-lg bg-white border border-slate-200/70 shadow-xs text-xs space-y-1"
              >
                <div className="font-semibold text-sm text-slate-900">{tar.name}</div>
                <div className="text-slate-600">
                  Boshlang‘ich: {formatSum(tar.base_fare)} • 1 km: {formatSum(tar.per_km_rate)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <button
              onClick={() => setView('home')}
              className="text-xs font-medium text-blue-600 hover:underline cursor-pointer flex items-center gap-1"
            >
              <MIcon name="arrow_back" className="text-[16px]" /> Orqaga
            </button>
            {myOrders.map((o) => (
              <div
                key={o.id}
                className="bg-white rounded-lg p-3.5 shadow-xs border border-slate-200/70 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded bg-slate-100 font-medium">
                    Mobil dastur
                  </span>
                  <div className="flex gap-1.5 text-blue-600">
                    <MIcon name="directions_car" className="text-[16px]" />
                    <MIcon name="ac_unit" className="text-[16px]" />
                  </div>
                </div>
                <div className="font-medium">
                  {o.pickup_address} → {o.dropoff_address}
                </div>
                <div className="flex justify-between font-medium">
                  <span className="text-slate-500">
                    {o.trip_distance_km ?? o.estimated_distance_km} km
                  </span>
                  <span className="text-blue-600">
                    {formatSum(o.trip_final_price ?? o.estimated_price)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </aside>

      <div className="flex-1 min-h-[360px]">
        <TaxiMap
          pickup={
            activeOrder
              ? {
                  lat: activeOrder.pickup_lat,
                  lng: activeOrder.pickup_lng,
                  label: activeOrder.pickup_address,
                }
              : null
          }
          dropoff={
            activeOrder
              ? {
                  lat: activeOrder.dropoff_lat,
                  lng: activeOrder.dropoff_lng,
                  label: activeOrder.dropoff_address,
                }
              : null
          }
          activeDriver={{ ...driverPos, label: 'Sizning avtomobilingiz' }}
          showApproachLine={Boolean(
            activeOrder && ['accepted', 'arriving'].includes(activeOrder.status),
          )}
        />
      </div>
    </div>
  );
}
