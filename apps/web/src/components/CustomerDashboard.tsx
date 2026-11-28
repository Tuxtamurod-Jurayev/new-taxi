import { useEffect, useState } from 'react';
import { Socket } from 'socket.io-client';
import { apiFetch, formatSum, TASHKENT_PLACES } from '../lib/api';
import { playOrderAlert } from '../lib/sound';
import { Lang, T } from '../i18n/translations';
import { AddressSearchInput } from './AddressSearchInput';
import { CargoPanel } from './CargoPanel';
import { MIcon } from './MIcon';
import { OrderChatPanel } from './OrderChatPanel';
import { MapDriver, TaxiMap } from './TaxiMap';

interface CustomerDashboardProps {
  lang: Lang;
  profile: any;
  socket: Socket | null;
  onProfileUpdated: (newAuth: any) => void;
}

function calcKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function CustomerDashboard({
  lang,
  profile,
  socket,
  onProfileUpdated,
}: CustomerDashboardProps) {
  const t = T[lang];
  const [tab, setTab] = useState<'map' | 'cargo' | 'history' | 'profile' | 'help'>('map');
  const [openTrip, setOpenTrip] = useState(false);
  const [selectedRouteIdx, setSelectedRouteIdx] = useState(0);
  const [tariffs, setTariffs] = useState<any[]>([]);
  const [selectedTariff, setSelectedTariff] = useState('tar_standard');
  const [nearbyDrivers, setNearbyDrivers] = useState<MapDriver[]>([]);
  const [pickup, setPickup] = useState({
    address: '',
    lat: TASHKENT_PLACES[0].lat,
    lng: TASHKENT_PLACES[0].lng,
  });
  const [dropoff, setDropoff] = useState({
    address: '',
    lat: TASHKENT_PLACES[1].lat,
    lng: TASHKENT_PLACES[1].lng,
  });
  const [mapSelectTarget, setMapSelectTarget] = useState<'pickup' | 'dropoff'>('dropoff');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card'>('cash');
  const [estimate, setEstimate] = useState<{
    distanceKm: number;
    durationMin?: number;
    estimatedPrice: number;
    routes?: Array<{
      index: number;
      routeType: string;
      distanceKm: number;
      durationMin: number;
      estimatedPrice: number;
      geometry: [number, number][];
    }>;
  } | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [activeOrder, setActiveOrder] = useState<any | null>(null);
  const [liveDriverPos, setLiveDriverPos] = useState<{ lat: number; lng: number } | null>(null);
  const [liveMeter, setLiveMeter] = useState<{
    distanceKm: number;
    currentPrice: number;
    durationSeconds: number;
  } | null>(null);
  const [waitCountdown, setWaitCountdown] = useState<number>(60);
  const [paidWaitInfo, setPaidWaitInfo] = useState<{ minutes: number; seconds: number; charge: number }>({
    minutes: 0,
    seconds: 0,
    charge: 0,
  });
  const [customerDebt, setCustomerDebt] = useState<{ total_unpaid: number; debts: any[] } | null>(
    null,
  );
  const [tripElapsedSec, setTripElapsedSec] = useState<number>(0);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [complaintText, setComplaintText] = useState('');
  const [complaintSent, setComplaintSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [arrivalNotice, setArrivalNotice] = useState<{
    title: string;
    body: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [drvForm, setDrvForm] = useState({
    passportNumber: '',
    licenseNumber: '',
    brand: 'Chevrolet',
    model: 'Cobalt',
    plateNumber: '',
    color: 'Oq',
  });

  async function refreshNearbyDrivers(lat: number, lng: number) {
    try {
      const nearData = await apiFetch(`/api/orders/nearby-drivers?lat=${lat}&lng=${lng}`);
      setNearbyDrivers(nearData);
    } catch {
      // ignore
    }
  }

  async function loadInitial() {
    try {
      const [tarData, nearData, myOrders, debtData] = await Promise.all([
        apiFetch('/api/orders/tariffs'),
        apiFetch(`/api/orders/nearby-drivers?lat=${pickup.lat}&lng=${pickup.lng}`),
        apiFetch('/api/orders/my'),
        apiFetch('/api/finance/customer/debts').catch(() => null),
      ]);
      setTariffs(tarData);
      setNearbyDrivers(nearData);
      setOrders(myOrders);
      if (debtData) setCustomerDebt(debtData);
      const current = myOrders.find(
        (o: any) => !['completed', 'cancelled'].includes(o.status),
      );
      if (current) {
        setActiveOrder(current);
        if (current.driver_lat && current.driver_lng) {
          setLiveDriverPos({ lat: current.driver_lat, lng: current.driver_lng });
        }
      }
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadInitial();
  }, []);

  useEffect(() => {
    refreshNearbyDrivers(pickup.lat, pickup.lng);
  }, [pickup.lat, pickup.lng]);

  useEffect(() => {
    if (!pickup.address || (!openTrip && !dropoff.address)) {
      setEstimate(null);
      return;
    }
    apiFetch('/api/orders/estimate', {
      method: 'POST',
      body: JSON.stringify({
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        dropoffLat: dropoff.lat,
        dropoffLng: dropoff.lng,
        tariffId: selectedTariff,
      }),
    })
      .then((res) => setEstimate(res))
      .catch(() => {});
  }, [pickup.address, pickup.lat, pickup.lng, dropoff.address, dropoff.lat, dropoff.lng, selectedTariff, openTrip]);

  useEffect(() => {
    if (!socket) return;
    const onOrderUpdated = (ord: any) => {
      setOrders((prev) => {
        const exists = prev.some((p) => p.id === ord.id);
        return exists ? prev.map((p) => (p.id === ord.id ? ord : p)) : [ord, ...prev];
      });
      setActiveOrder((prev: any) => {
        if (!prev || prev.id === ord.id) {
          if (ord.driver_lat && ord.driver_lng) {
            setLiveDriverPos({ lat: ord.driver_lat, lng: ord.driver_lng });
          }
          return ord;
        }
        return prev;
      });
    };
    const onDriverLoc = (payload: any) => {
      setLiveDriverPos({ lat: payload.lat, lng: payload.lng });
    };
    const onNearbyMove = (payload: any) => {
      setNearbyDrivers((prev) => {
        const idx = prev.findIndex((d) => d.driver_id === payload.driverId);
        if (idx === -1) return prev;
        const next = [...prev];
        next[idx] = { ...next[idx], lat: payload.lat, lng: payload.lng };
        return next;
      });
    };
    const onTripMeter = (payload: any) => {
      setLiveMeter(payload);
    };
    const onCustomerNotification = (payload: any) => {
      setArrivalNotice({
        title: payload.title || 'Avtomashina yetib keldi!',
        body: payload.body || '60 soniya bepul kutish boshlandi',
      });
      playOrderAlert(true, true);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(payload.title || 'Avtomashina yetib keldi!', {
            body: payload.body || '60 soniya bepul kutish boshlandi',
          });
        } catch {
          // ignore
        }
      }
    };

    socket.on('order:updated', onOrderUpdated);
    socket.on('driver:location', onDriverLoc);
    socket.on('driver:nearby_move', onNearbyMove);
    socket.on('trip:meter', onTripMeter);
    socket.on('customer:notification', onCustomerNotification);

    return () => {
      socket.off('order:updated', onOrderUpdated);
      socket.off('driver:location', onDriverLoc);
      socket.off('driver:nearby_move', onNearbyMove);
      socket.off('trip:meter', onTripMeter);
      socket.off('customer:notification', onCustomerNotification);
    };
  }, [socket]);

  useEffect(() => {
    if (!activeOrder || !['arrived', 'waiting'].includes(activeOrder.status)) return;
    const interval = setInterval(() => {
      const arrivedMs = activeOrder.arrived_at ? Date.parse(activeOrder.arrived_at) : Date.now();
      const freeSec = activeOrder.tariff_snapshot?.free_wait_seconds ?? 60;
      const ratePerMin = activeOrder.tariff_snapshot?.wait_rate_per_min ?? 3000;
      const elapsedSec = Math.max(0, Math.floor((Date.now() - arrivedMs) / 1000));
      const freeRem = Math.max(0, freeSec - elapsedSec);
      setWaitCountdown(freeRem);
      const billableSec = Math.max(0, elapsedSec - freeSec);
      const paidMin = billableSec > 0 && ratePerMin > 0 ? Math.ceil(billableSec / 60) : 0;
      const exactCharge = billableSec > 0 && ratePerMin > 0 ? Math.round((billableSec / 60) * ratePerMin) : 0;
      setPaidWaitInfo({ minutes: paidMin, seconds: billableSec, charge: exactCharge });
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

  async function handleCreateOrder() {
    setError(null);
    setArrivalNotice(null);
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
    setBusy(true);
    try {
      const selectedRoute = estimate?.routes?.[selectedRouteIdx];
      const ord = await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          pickupAddress: pickup.address,
          dropoffAddress: openTrip ? undefined : dropoff.address,
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          dropoffLat: openTrip ? undefined : dropoff.lat,
          dropoffLng: openTrip ? undefined : dropoff.lng,
          destinationType: openTrip ? 'open_trip' : 'standard',
          routeGeometry: openTrip ? undefined : selectedRoute?.geometry,
          tariffId: selectedTariff,
          paymentMethod,
        }),
      });
      setActiveOrder(ord);
      setLiveMeter(null);
      socket?.emit('join:order', ord.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelOrder() {
    if (!activeOrder) return;
    setBusy(true);
    try {
      const ord = await apiFetch(`/api/orders/${activeOrder.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      setActiveOrder(null);
      setOrders((prev) => prev.map((p) => (p.id === ord.id ? ord : p)));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handlePayCard() {
    if (!activeOrder) return;
    const ord = await apiFetch(`/api/orders/${activeOrder.id}/pay`, {
      method: 'POST',
      body: JSON.stringify({ method: 'card' }),
    });
    setActiveOrder(ord);
  }

  async function handleRate() {
    if (!activeOrder) return;
    const ord = await apiFetch(`/api/orders/${activeOrder.id}/rate`, {
      method: 'POST',
      body: JSON.stringify({ score: ratingScore, comment: ratingComment }),
    });
    setActiveOrder(ord);
  }

  async function handleComplaint() {
    if (!activeOrder || !complaintText.trim()) return;
    await apiFetch(`/api/orders/${activeOrder.id}/complaint`, {
      method: 'POST',
      body: JSON.stringify({
        subject: `Buyurtma ${activeOrder.id} yuzasidan`,
        description: complaintText,
      }),
    });
    setComplaintSent(true);
    setComplaintText('');
  }

  async function handleBecomeDriver(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch('/api/auth/register-driver', {
        method: 'POST',
        body: JSON.stringify(drvForm),
      });
      onProfileUpdated(res);
    } catch (err: any) {
      setError(err.message);
    }
  }

  function calcTariffPreview(tar: any) {
    if (openTrip) return tar.base_fare;
    const activeRoute = estimate?.routes?.[selectedRouteIdx];
    const km = activeRoute?.distanceKm ?? estimate?.distanceKm ?? 0;
    if (km <= 0) return tar.base_fare;
    const includedKm = tar.included_km ?? 2;
    const extraKm = Math.max(0, km - includedKm);
    const raw = tar.base_fare + Math.round(extraKm * tar.per_km_rate);
    return Math.max(tar.min_fare, Math.round(raw / 100) * 100);
  }

  // Live approach distance/ETA when driver has accepted and is heading to customer
  const approachKm =
    activeOrder && liveDriverPos && ['accepted', 'arriving'].includes(activeOrder.status)
      ? Number(
          calcKm(
            liveDriverPos.lat,
            liveDriverPos.lng,
            activeOrder.pickup_lat,
            activeOrder.pickup_lng,
          ).toFixed(2),
        )
      : null;
  const approachEtaMin = approachKm !== null ? Math.max(1, Math.round(approachKm * 2.5)) : null;

  return (
    <div className="h-[calc(100vh-64px)] bg-slate-50 text-slate-800 relative flex flex-col">
      {/* Top Navigation */}
      <div className="bg-white/95 backdrop-blur-md border-b border-slate-200/70 px-3 py-2 flex items-center justify-between gap-2 z-20 shadow-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'map', label: 'Yo‘lovchi', icon: 'local_taxi' },
            { id: 'cargo', label: 'Yuk tashish', icon: 'local_shipping' },
            { id: 'history', label: t.history, icon: 'history' },
            { id: 'profile', label: t.profile, icon: 'person' },
            { id: 'help', label: t.helpCenter, icon: 'help' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap border ${
                tab === item.id
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-slate-50 text-slate-600 border-slate-200/70 hover:bg-slate-100'
              }`}
            >
              <MIcon name={item.icon} className="text-[16px]" />
              {item.label}
            </button>
          ))}
        </div>
        <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2.5 py-1 rounded-lg">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          {nearbyDrivers.length} ta taksi yaqinda
        </span>
      </div>

      {tab === 'cargo' && <CargoPanel lang={lang} socket={socket} />}

      {tab === 'map' && (
        <div className="flex-1 relative overflow-hidden">
          {arrivalNotice && (
            <div className="absolute top-3 right-3 left-3 md:left-auto md:w-[400px] z-[450] bg-emerald-600 text-white rounded-lg shadow-lg border border-emerald-500 p-3.5 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <MIcon name="notifications_active" className="text-[20px] mt-0.5 shrink-0 animate-bounce" />
                <div>
                  <div className="text-sm font-medium">{arrivalNotice.title}</div>
                  <div className="text-xs opacity-90 mt-0.5">{arrivalNotice.body}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setArrivalNotice(null)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <MIcon name="close" className="text-[18px]" />
              </button>
            </div>
          )}
          <TaxiMap
            pickup={
              activeOrder
                ? {
                    lat: activeOrder.pickup_lat,
                    lng: activeOrder.pickup_lng,
                    label: activeOrder.pickup_address,
                  }
                : pickup.address
                  ? { lat: pickup.lat, lng: pickup.lng, label: pickup.address }
                  : null
            }
            dropoff={
              openTrip && !activeOrder
                ? null
                : activeOrder?.destination_type === 'open_trip'
                  ? null
                  : activeOrder
                    ? {
                        lat: activeOrder.dropoff_lat,
                        lng: activeOrder.dropoff_lng,
                        label: activeOrder.dropoff_address,
                      }
                    : dropoff.address
                      ? { lat: dropoff.lat, lng: dropoff.lng, label: dropoff.address }
                      : null
            }
            activeDriver={
              liveDriverPos
                ? { ...liveDriverPos, label: activeOrder?.driver_first_name || 'Haydovchi' }
                : null
            }
            showApproachLine={Boolean(
              activeOrder && ['accepted', 'arriving'].includes(activeOrder.status),
            )}
            routes={
              !activeOrder && !openTrip
                ? estimate?.routes || []
                : activeOrder?.selected_route_geometry
                  ? [
                      {
                        index: 0,
                        routeType: 'primary',
                        geometry: activeOrder.selected_route_geometry,
                      },
                    ]
                  : []
            }
            selectedRouteIndex={selectedRouteIdx}
            nearbyDrivers={activeOrder ? [] : nearbyDrivers}
            onMapClick={async (lat, lng) => {
              if (activeOrder) return;
              let label = `Nuqta (${lat}, ${lng})`;
              try {
                const res = await fetch(
                  `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`,
                );
                if (res.ok) {
                  const data = await res.json();
                  if (data.display_name) {
                    label = String(data.display_name).split(',').slice(0, 2).join(', ');
                  }
                }
              } catch {
                // fallback
              }
              if (mapSelectTarget === 'pickup') {
                setPickup({ address: label, lat, lng });
              } else {
                setDropoff({ address: label, lat, lng });
              }
            }}
          />

          {/* Floating Route Input */}
          {!activeOrder && (
            <div className="absolute top-3 left-3 right-3 md:left-4 md:right-auto md:w-[440px] z-[400] bg-white/95 backdrop-blur-md rounded-lg shadow-md border border-slate-200/70 p-3 space-y-2">
              <AddressSearchInput
                value={pickup.address}
                placeholder={t.pickupPlaceholder}
                lang={lang}
                dotColor="bg-emerald-500"
                onSelect={(place) => setPickup(place)}
                rightActions={
                  <>
                    <button
                      type="button"
                      disabled={locating}
                      onClick={() => {
                        if (!navigator.geolocation) {
                          setError('Brauzer GPS joylashuvni qo‘llab-quvvatlamaydi');
                          return;
                        }
                        setLocating(true);
                        navigator.geolocation.getCurrentPosition(
                          async (pos) => {
                            const lat = Number(pos.coords.latitude.toFixed(5));
                            const lng = Number(pos.coords.longitude.toFixed(5));
                            let label: string = t.locateMe;
                            try {
                              const r = await fetch(
                                `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`,
                              );
                              if (r.ok) {
                                const d = await r.json();
                                if (d.display_name) {
                                  label = String(d.display_name).split(',').slice(0, 2).join(', ');
                                }
                              }
                            } catch {
                              // keep default label
                            }
                            setPickup({ address: label, lat, lng });
                            setLocating(false);
                          },
                          () => {
                            setLocating(false);
                            setError('GPS joylashuvni olishga ruxsat berilmadi');
                          },
                          { enableHighAccuracy: true, timeout: 8000 },
                        );
                      }}
                      title={t.locateMe}
                      className={`px-2 py-1.5 rounded-lg cursor-pointer transition ${
                        locating
                          ? 'bg-blue-100 text-blue-700 animate-pulse'
                          : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
                      }`}
                    >
                      <MIcon name="my_location" className="text-[17px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMapSelectTarget('pickup')}
                      title="Xaritadan A nuqtani belgilash"
                      className={`px-2 py-1.5 rounded-lg cursor-pointer transition ${
                        mapSelectTarget === 'pickup'
                          ? 'bg-emerald-500 text-white'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      <MIcon name="location_on" className="text-[17px]" />
                    </button>
                  </>
                }
              />

              {!openTrip && (
                <AddressSearchInput
                  value={dropoff.address}
                  placeholder={t.dropoffPlaceholder}
                  lang={lang}
                  dotColor="bg-amber-400"
                  onSelect={(place) => setDropoff(place)}
                  rightActions={
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const prevPickup = pickup;
                          setPickup(dropoff);
                          setDropoff(prevPickup);
                        }}
                        title="Manzillarni almashtirish"
                        className="px-2 py-1.5 rounded-lg cursor-pointer bg-slate-100 text-slate-600 hover:bg-slate-200 transition"
                      >
                        <MIcon name="swap_vert" className="text-[17px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMapSelectTarget('dropoff')}
                        title="Xaritadan B nuqtani belgilash"
                        className={`px-2 py-1.5 rounded-lg cursor-pointer transition ${
                          mapSelectTarget === 'dropoff'
                            ? 'bg-amber-400 text-slate-900'
                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                        }`}
                      >
                        <MIcon name="location_on" className="text-[17px]" />
                      </button>
                    </>
                  }
                />
              )}

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setOpenTrip(!openTrip)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition cursor-pointer flex items-center gap-1 ${
                    openTrip
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-50 text-slate-600 border border-slate-200/70 hover:bg-slate-100'
                  }`}
                >
                  <MIcon name="speed" className="text-[14px]" />
                  Manzilsiz (GPS)
                </button>
                {!openTrip &&
                  TASHKENT_PLACES.slice(1, 5).map((place) => (
                    <button
                      key={place.name}
                      type="button"
                      onClick={() =>
                        setDropoff({ address: place.name, lat: place.lat, lng: place.lng })
                      }
                      className={`px-2.5 py-1 rounded text-[11px] font-medium transition cursor-pointer ${
                        dropoff.address === place.name
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : 'bg-slate-50 text-slate-600 border border-slate-200/70 hover:bg-slate-100'
                      }`}
                    >
                      {place.name.replace('Toshkent Xalqaro ', '')}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Floating Bottom Sheet */}
          <div className="absolute bottom-3 left-3 right-3 md:left-4 md:right-auto md:w-[440px] z-[400] bg-white/95 backdrop-blur-md rounded-lg shadow-lg border border-slate-200/70 p-4 space-y-3 max-h-[65vh] overflow-y-auto">
            {error && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {error}
              </div>
            )}

            {!activeOrder ? (
              <>
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <span className="font-medium text-slate-500 uppercase tracking-wider">
                      Tarifni tanlang
                    </span>
                    {nearbyDrivers[0]?.etaMinutes &&
                    nearbyDrivers[0]?.distanceKm !== undefined &&
                    nearbyDrivers[0].distanceKm <= 30 ? (
                      <div className="text-[11px] text-emerald-700 mt-0.5">
                        Eng yaqin faol taksi: ~{nearbyDrivers[0].etaMinutes} daq (
                        {nearbyDrivers[0].distanceKm} km)
                      </div>
                    ) : nearbyDrivers.length > 0 ? (
                      <div className="text-[11px] text-emerald-700 mt-0.5">
                        Platformada {nearbyDrivers.length} ta faol taksi mavjud
                      </div>
                    ) : null}
                  </div>
                  {!openTrip && estimate && (
                    <span className="px-2.5 py-1 rounded bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                      {estimate.routes?.[selectedRouteIdx]?.distanceKm ?? estimate.distanceKm} km
                      {estimate.routes?.[selectedRouteIdx]?.durationMin
                        ? ` • ~${estimate.routes[selectedRouteIdx].durationMin} daq`
                        : ''}
                    </span>
                  )}
                </div>

                {!openTrip && estimate?.routes && estimate.routes.length > 1 && (
                  <div className="grid grid-cols-2 gap-2">
                    {estimate.routes.map((rt) => (
                      <button
                        key={rt.index}
                        type="button"
                        onClick={() => setSelectedRouteIdx(rt.index)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium text-left cursor-pointer transition ${
                          selectedRouteIdx === rt.index
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        {rt.index === 0 ? 'Asosiy yo‘l' : 'Muqobil yo‘l'}: {rt.distanceKm} km (
                        {rt.durationMin} daq)
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  {tariffs.map((tar) => {
                    const price = calcTariffPreview(tar);
                    const selected = selectedTariff === tar.id;
                    return (
                      <button
                        key={tar.id}
                        onClick={() => setSelectedTariff(tar.id)}
                        className={`p-3 rounded-lg border text-left transition cursor-pointer ${
                          selected
                            ? 'bg-amber-50 border-amber-400 shadow-xs'
                            : 'bg-slate-50 border-slate-200/80 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-sm text-slate-800">{tar.name}</span>
                          <MIcon
                            name="directions_car"
                            className={`text-[20px] ${
                              selected ? 'text-amber-500' : 'text-slate-400'
                            }`}
                          />
                        </div>
                        <div className="text-sm font-semibold text-slate-900 mt-1">
                          {formatSum(price)}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'cash', label: t.cash, icon: 'payments' },
                    { id: 'card', label: t.card, icon: 'credit_card' },
                  ].map((pm) => (
                    <button
                      key={pm.id}
                      onClick={() => setPaymentMethod(pm.id as any)}
                      className={`py-2 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition ${
                        paymentMethod === pm.id
                          ? 'bg-blue-50 border-blue-300 text-blue-700'
                          : 'bg-slate-50 border-slate-200/70 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <MIcon name={pm.icon} className="text-[17px]" />
                      {pm.label}
                    </button>
                  ))}
                </div>

                {customerDebt && customerDebt.total_unpaid > 0 && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 space-y-2 text-xs">
                    <div className="font-medium text-rose-800">
                      To‘lanmagan kutish qarzingiz mavjud: {formatSum(customerDebt.total_unpaid)}
                    </div>
                    <div className="text-[11px] text-rose-700">
                      Yangi buyurtma berishdan oldin haydovchi kutish kompensatsiyasini to‘lang.
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError(null);
                        try {
                          const res = await apiFetch('/api/finance/customer/debts/pay', {
                            method: 'POST',
                            body: JSON.stringify({ paymentMethod: 'card' }),
                          });
                          setCustomerDebt(res);
                        } catch (e: any) {
                          setError(e.message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="w-full py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer disabled:opacity-50"
                    >
                      Qarzni to‘lash ({formatSum(customerDebt.total_unpaid)})
                    </button>
                  </div>
                )}

                <button
                  onClick={handleCreateOrder}
                  disabled={
                    busy ||
                    !pickup.address ||
                    (!openTrip && !dropoff.address) ||
                    Boolean(customerDebt && customerDebt.total_unpaid > 0)
                  }
                  className="w-full py-3 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-medium text-sm shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  {t.orderTaxi}
                </button>
              </>
            ) : (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-amber-50/80 border border-amber-200/80 space-y-2">
                  <div className="text-[11px] uppercase tracking-wider text-amber-700 font-medium">
                    Buyurtma #{activeOrder.id}
                  </div>
                  <div className="text-base font-semibold text-slate-900">
                    {t.statuses[activeOrder.status as keyof typeof t.statuses] ||
                      activeOrder.status}
                  </div>
                  {approachKm !== null && (
                    <div className="text-xs text-blue-700 font-medium flex items-center gap-1.5">
                      <MIcon name="near_me" className="text-[16px]" />
                      Haydovchi sizga kelmoqda: ~{approachEtaMin} daq ({approachKm} km)
                    </div>
                  )}
                  <div className="grid grid-cols-4 gap-1.5 pt-1">
                    {[
                      {
                        label: 'Qidiruv',
                        active: [
                          'searching',
                          'accepted',
                          'arriving',
                          'arrived',
                          'waiting',
                          'in_progress',
                          'completed',
                        ].includes(activeOrder.status),
                      },
                      {
                        label: 'Yo‘lda',
                        active: [
                          'accepted',
                          'arriving',
                          'arrived',
                          'waiting',
                          'in_progress',
                          'completed',
                        ].includes(activeOrder.status),
                      },
                      {
                        label: 'Kutish',
                        active: ['arrived', 'waiting', 'in_progress', 'completed'].includes(
                          activeOrder.status,
                        ),
                      },
                      {
                        label: 'Safar',
                        active: ['in_progress', 'completed'].includes(activeOrder.status),
                      },
                    ].map((st) => (
                      <div key={st.label} className="space-y-1">
                        <div
                          className={`h-1 rounded ${
                            st.active ? 'bg-amber-400' : 'bg-amber-200/50'
                          }`}
                        />
                        <div className="text-[10px] font-medium text-slate-500 text-center">
                          {st.label}
                        </div>
                      </div>
                    ))}
                  </div>
                  {['arrived', 'waiting'].includes(activeOrder.status) && (
                    <div className="space-y-1">
                      {waitCountdown > 0 ? (
                        <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                          <MIcon name="schedule" className="text-[16px]" />
                          Bepul kutish: {waitCountdown} soniya
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-xs text-rose-700 font-medium bg-rose-50 px-2.5 py-1.5 rounded border border-rose-200">
                          <span className="flex items-center gap-1">
                            <MIcon name="timer" className="text-[15px]" />
                            Pullik kutish ({paidWaitInfo.seconds} soniya)
                          </span>
                          <span className="font-medium">{formatSum(paidWaitInfo.charge)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {activeOrder.driver_id &&
                  ['arrived', 'waiting', 'in_progress'].includes(activeOrder.status) && (
                    <OrderChatPanel
                      orderId={activeOrder.id}
                      currentUserId={profile.user.id}
                      socket={socket}
                    />
                  )}

                {activeOrder.driver_id && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-medium text-sm text-slate-900">
                          {activeOrder.driver_first_name} {activeOrder.driver_last_name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {activeOrder.vehicle_color} {activeOrder.vehicle_brand}{' '}
                          {activeOrder.vehicle_model}
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-medium text-xs text-slate-900">
                          {activeOrder.vehicle_plate}
                        </span>
                        <div className="text-xs text-amber-600 font-medium flex items-center justify-end gap-1 mt-1">
                          <MIcon name="star" filled className="text-[15px] text-amber-400" />
                          {activeOrder.driver_rating}
                        </div>
                      </div>
                    </div>
                    <a
                      href={`tel:${activeOrder.driver_phone}`}
                      className="w-full py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-800 flex items-center justify-center gap-1.5"
                    >
                      <MIcon name="call" className="text-[16px] text-emerald-600" />
                      {activeOrder.driver_phone}
                    </a>
                  </div>
                )}

                {activeOrder.status === 'in_progress' && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                    <div>
                      <div className="text-xs font-medium text-emerald-700">{t.taximeter}</div>
                      <div className="text-xl font-semibold text-slate-900">
                        {formatSum(
                          liveMeter?.currentPrice ??
                            activeOrder.trip_final_price ??
                            activeOrder.tariff_snapshot?.base_fare ??
                            5000,
                        )}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-medium text-emerald-700">
                        {(liveMeter?.distanceKm ?? activeOrder.trip_distance_km ?? 0).toFixed(2)} km
                      </div>
                      <div className="text-slate-600 font-mono font-medium">
                        {String(Math.floor(tripElapsedSec / 60)).padStart(2, '0')}:
                        {String(tripElapsedSec % 60).padStart(2, '0')}
                      </div>
                    </div>
                  </div>
                )}

                {activeOrder.status === 'completed' && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 space-y-2.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Yakuniy masofa:</span>
                      <span className="font-medium text-slate-900">
                        {activeOrder.trip_distance_km ?? 0} km
                      </span>
                    </div>
                    <div className="flex justify-between text-base font-semibold">
                      <span>Umumiy to‘lov:</span>
                      <span className="text-blue-600">
                        {formatSum(activeOrder.payment_amount ?? activeOrder.trip_final_price)}
                      </span>
                    </div>
                    {activeOrder.payment_status !== 'paid' && (
                      <button
                        onClick={handlePayCard}
                        className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-medium text-xs cursor-pointer"
                      >
                        {t.payCardBtn}
                      </button>
                    )}

                    {!activeOrder.rating_score ? (
                      <div className="pt-2 border-t border-slate-200 space-y-2">
                        <div className="text-xs font-medium">{t.rateDriverTitle}</div>
                        <div className="flex gap-1.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <button
                              key={s}
                              onClick={() => setRatingScore(s)}
                              className={`p-1.5 rounded border cursor-pointer ${
                                ratingScore >= s
                                  ? 'bg-amber-50 border-amber-400 text-amber-500'
                                  : 'border-slate-200 text-slate-400'
                              }`}
                            >
                              <MIcon name="star" filled={ratingScore >= s} className="text-[18px]" />
                            </button>
                          ))}
                        </div>
                        <input
                          value={ratingComment}
                          onChange={(e) => setRatingComment(e.target.value)}
                          placeholder="Izoh qoldiring..."
                          className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs"
                        />
                        <button
                          onClick={handleRate}
                          className="w-full py-2 rounded-lg bg-amber-400 text-slate-900 font-medium text-xs cursor-pointer"
                        >
                          {t.submitRating}
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          setActiveOrder(null);
                          setComplaintSent(false);
                        }}
                        className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer transition"
                      >
                        Yangi buyurtma berish
                      </button>
                    )}

                    {!complaintSent ? (
                      <div className="pt-2 border-t border-slate-200/70 flex gap-1.5">
                        <input
                          value={complaintText}
                          onChange={(e) => setComplaintText(e.target.value)}
                          placeholder="Shikoyat bo‘lsa yozing..."
                          className="flex-1 px-2.5 py-1.5 rounded bg-white border border-slate-200 text-[11px]"
                        />
                        <button
                          onClick={handleComplaint}
                          className="px-2.5 py-1.5 rounded bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <MIcon name="report_problem" className="text-[15px]" />
                          Yuborish
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px] text-emerald-700 font-medium text-center">
                        Shikoyatingiz administratorga yuborildi.
                      </div>
                    )}
                  </div>
                )}

                {!['completed', 'cancelled'].includes(activeOrder.status) && (
                  <button
                    onClick={handleCancelOrder}
                    disabled={busy}
                    className="w-full py-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-xs font-medium cursor-pointer"
                  >
                    {t.cancelOrder}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="flex-1 overflow-y-auto p-4 max-w-2xl w-full mx-auto space-y-3">
          <div className="flex items-center gap-3 mb-2">
            <button
              onClick={() => setTab('map')}
              className="h-9 w-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
            >
              <MIcon name="arrow_back" />
            </button>
            <h2 className="text-lg font-semibold text-slate-900">{t.history}</h2>
          </div>

          {orders.map((o) => (
            <div
              key={o.id}
              className="bg-white rounded-lg p-4 shadow-xs border border-slate-200/70 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium">
                  <MIcon name="near_me" className="text-[15px] text-blue-600" />
                  Mobil dastur
                </span>
                <div className="flex items-center gap-2 text-blue-600">
                  <MIcon name="directions_car" className="text-[18px]" />
                  <MIcon name="ac_unit" className="text-[18px]" />
                </div>
              </div>

              <div className="space-y-1.5 text-xs font-medium text-slate-800">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-amber-400 shrink-0" />
                  <span className="truncate">{o.pickup_address}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-blue-600 shrink-0" />
                  <span className="truncate">{o.dropoff_address}</span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100">
                <span>Masofa</span>
                <span className="font-medium text-slate-800 flex items-center gap-1">
                  <MIcon name="location_on" className="text-[15px] text-slate-400" />
                  {o.trip_distance_km ?? o.estimated_distance_km} km
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">Umumiy summa</span>
                <span className="text-base font-semibold text-blue-600">
                  {formatSum(o.trip_final_price ?? o.estimated_price)}
                </span>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    o.status === 'completed'
                      ? 'bg-emerald-100 text-emerald-700'
                      : o.status === 'cancelled'
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {o.status === 'completed' ? 'Yakunlandi' : o.status}
                </span>
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <MIcon name="schedule" className="text-[14px]" />
                  {new Date(o.created_at).toLocaleString('uz-UZ')}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'profile' && (
        <div className="flex-1 overflow-y-auto p-4 max-w-xl w-full mx-auto space-y-4">
          <div className="p-5 rounded-lg bg-white border border-slate-200/70 shadow-xs space-y-1">
            <div className="font-semibold text-base text-slate-900">
              {profile.user.first_name} {profile.user.last_name}
            </div>
            <div className="text-xs text-slate-500 font-mono mt-0.5">{profile.user.phone}</div>
            <div className="text-xs text-blue-600 font-medium mt-1">
              Rollar: {profile.roles.join(', ')}
            </div>
            <div className="text-[11px] text-slate-400 pt-2">
              Yangi haydovchilarni qo‘shish va linyaga chiqarish faqat administrator tomonidan amalga oshiriladi.
            </div>
          </div>
        </div>
      )}

      {tab === 'help' && (
        <div className="flex-1 overflow-y-auto p-4 max-w-xl w-full mx-auto">
          <div className="p-5 rounded-lg bg-white border border-slate-200/70 shadow-xs space-y-2 text-xs text-slate-600">
            <div className="font-semibold text-sm text-slate-900">Yagona Taxi Yordam Markazi</div>
            <p>24/7 Qo‘llab-quvvatlash: +998 71 200 00 00</p>
            <p>
              Mijoz oldiga haydovchi kelishi bepul (0 so‘m). Yetib kelgandan keyin 60 soniya
              bepul kutish beriladi.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
