import { useEffect, useState } from 'react';
import { Socket } from 'socket.io-client';
import {
  apiFetch,
  createSocket,
  formatSum,
  getOrCreateDeviceId,
  setGuestToken,
} from './lib/api';
import { MapDriver, TaxiMap } from './components/TaxiMap';

function MIcon({ name, className = '' }: { name: string; className?: string }) {
  return <span className={`material-symbols-rounded ${className}`}>{name}</span>;
}

interface Place {
  address: string;
  lat: number;
  lng: number;
}

const RECENT_KEY = 'yagona_recent_places';
const FAV_KEY = 'yagona_fav_places';

export default function App() {
  const [splashReady, setSplashReady] = useState(false);
  const [minSplashDone, setMinSplashDone] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [socket, setSocket] = useState<Socket | null>(null);

  const [tariffs, setTariffs] = useState<any[]>([]);
  const [selectedTariff, setSelectedTariff] = useState('tar_standard');
  const [nearbyDrivers, setNearbyDrivers] = useState<MapDriver[]>([]);
  const [gpsStatus, setGpsStatus] = useState<'checking' | 'granted' | 'denied'>('checking');
  const [gpsHint, setGpsHint] = useState<string | null>(null);

  const [pickup, setPickup] = useState<Place | null>(null);
  const [dropoff, setDropoff] = useState<Place | null>(null);
  const [openTrip, setOpenTrip] = useState(false);
  const [mapSelectTarget, setMapSelectTarget] = useState<'pickup' | 'dropoff'>('dropoff');
  const [estimate, setEstimate] = useState<any | null>(null);

  // Address Search & Favorites
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ name: string; lat: number; lng: number }>>([]);
  const [searchingAddr, setSearchingAddr] = useState(false);
  const [recentPlaces, setRecentPlaces] = useState<Place[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [favPlaces, setFavPlaces] = useState<{ home?: Place; work?: Place }>(() => {
    try {
      return JSON.parse(localStorage.getItem(FAV_KEY) || '{}');
    } catch {
      return {};
    }
  });

  const [activeOrder, setActiveOrder] = useState<any | null>(null);
  const [liveDriverPos, setLiveDriverPos] = useState<{ lat: number; lng: number } | null>(null);
  const [liveMeter, setLiveMeter] = useState<{
    distanceKm: number;
    currentPrice: number;
    durationSeconds: number;
  } | null>(null);
  const [waitCountdown, setWaitCountdown] = useState<number>(60);
  const [paidWaitInfo, setPaidWaitInfo] = useState<{ seconds: number; charge: number }>({
    seconds: 0,
    charge: 0,
  });
  const [unpaidDebt, setUnpaidDebt] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setMinSplashDone(true), 2200);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (minSplashDone && dataReady) setSplashReady(true);
  }, [minSplashDone, dataReady]);

  useEffect(() => {
    const onUp = () => {
      setOnline(true);
      setError(null);
      initGuestSession();
    };
    const onDown = () => {
      setOnline(false);
      setError('Internet aloqasi mavjud emas. Tarmoqni tekshiring.');
    };
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);

  async function initGuestSession() {
    try {
      setError(null);
      const deviceId = getOrCreateDeviceId();
      const sess = await apiFetch('/api/public/guest/session', {
        method: 'POST',
        body: JSON.stringify({ deviceId }),
      });
      setGuestToken(sess.token);
      setUnpaidDebt(Number(sess.unpaidDebt || 0));
      if (sess.activeOrder) {
        setActiveOrder(sess.activeOrder);
        if (sess.activeOrder.driver_lat && sess.activeOrder.driver_lng) {
          setLiveDriverPos({
            lat: sess.activeOrder.driver_lat,
            lng: sess.activeOrder.driver_lng,
          });
        }
      }
      const tarData = await apiFetch('/api/public/tariffs');
      setTariffs(tarData);
      setSocket((prev) => {
        if (prev) prev.disconnect();
        return createSocket(sess.token);
      });
    } catch (e: any) {
      setError(e.message || 'Xizmat vaqtincha mavjud emas. Qayta urinib ko‘ring.');
    } finally {
      setDataReady(true);
    }
  }

  function detectGpsLocation() {
    if (!navigator.geolocation) {
      setGpsStatus('denied');
      setGpsHint('Joylashuvingizni aniqlash uchun GPS ruxsati kerak.');
      return;
    }
    setGpsStatus('checking');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setGpsStatus('granted');
        setGpsHint(null);
        setPickup({ address: `GPS (${lat}, ${lng})`, lat, lng });
        try {
          const rev = await apiFetch(`/api/public/reverse-geocode?lat=${lat}&lng=${lng}`);
          if (rev?.address) setPickup({ address: rev.address, lat, lng });
        } catch {
          // keep coordinate label
        }
        try {
          const near = await apiFetch(`/api/public/nearby-drivers?lat=${lat}&lng=${lng}`);
          setNearbyDrivers(near);
        } catch {
          // ignore
        }
      },
      () => {
        setGpsStatus('denied');
        setGpsHint('Joylashuvingizni aniqlash uchun GPS ruxsati kerak.');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  useEffect(() => {
    initGuestSession();
    detectGpsLocation();
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onOrderUpdated = (ord: any) => {
      setActiveOrder(ord);
      if (ord.driver_lat && ord.driver_lng) {
        setLiveDriverPos({ lat: ord.driver_lat, lng: ord.driver_lng });
      }
    };
    const onDriverLoc = (p: any) => setLiveDriverPos({ lat: p.lat, lng: p.lng });
    const onTripMeter = (p: any) => setLiveMeter(p);

    socket.on('order:updated', onOrderUpdated);
    socket.on('driver:location', onDriverLoc);
    socket.on('trip:meter', onTripMeter);
    return () => {
      socket.off('order:updated', onOrderUpdated);
      socket.off('driver:location', onDriverLoc);
      socket.off('trip:meter', onTripMeter);
    };
  }, [socket]);

  useEffect(() => {
    if (!pickup || !dropoff || openTrip) {
      setEstimate(null);
      return;
    }
    apiFetch('/api/public/estimate', {
      method: 'POST',
      body: JSON.stringify({
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        dropoffLat: dropoff.lat,
        dropoffLng: dropoff.lng,
        tariffId: selectedTariff,
      }),
    })
      .then(setEstimate)
      .catch(() => setError('Ushbu manzilga yo‘nalish topilmadi.'));
  }, [pickup, dropoff, selectedTariff, openTrip]);

  useEffect(() => {
    if (!activeOrder || !['arrived', 'waiting'].includes(activeOrder.status)) return;
    const interval = setInterval(() => {
      const arrivedMs = activeOrder.arrived_at ? Date.parse(activeOrder.arrived_at) : Date.now();
      const freeSec = activeOrder.tariff_snapshot?.free_wait_seconds ?? 60;
      const ratePerMin = activeOrder.tariff_snapshot?.wait_rate_per_min ?? 3000;
      const elapsedSec = Math.max(0, Math.floor((Date.now() - arrivedMs) / 1000));
      setWaitCountdown(Math.max(0, freeSec - elapsedSec));
      const billableSec = Math.max(0, elapsedSec - freeSec);
      const exactCharge =
        billableSec > 0 && ratePerMin > 0 ? Math.round((billableSec / 60) * ratePerMin) : 0;
      setPaidWaitInfo({ seconds: billableSec, charge: exactCharge });
    }, 1000);
    return () => clearInterval(interval);
  }, [activeOrder]);

  useEffect(() => {
    if (!searchOpen || searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingAddr(true);
      try {
        const res = await apiFetch(`/api/public/geocode?q=${encodeURIComponent(searchQuery)}`);
        setSearchResults(res || []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearchingAddr(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen]);

  function selectDestination(place: Place) {
    setOpenTrip(false);
    setDropoff(place);
    setSearchOpen(false);
    setSearchQuery('');
    const nextRecent = [place, ...recentPlaces.filter((p) => p.address !== place.address)].slice(0, 5);
    setRecentPlaces(nextRecent);
    localStorage.setItem(RECENT_KEY, JSON.stringify(nextRecent));
  }

  function saveFavorite(key: 'home' | 'work', place: Place) {
    const next = { ...favPlaces, [key]: place };
    setFavPlaces(next);
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
  }

  async function handleCreateOrder() {
    if (!pickup) return;
    setBusy(true);
    setError(null);
    try {
      const ord = await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          pickupAddress: pickup.address,
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          dropoffAddress: openTrip ? 'Erkin yo‘nalish' : dropoff?.address,
          dropoffLat: openTrip ? pickup.lat : dropoff?.lat,
          dropoffLng: openTrip ? pickup.lng : dropoff?.lng,
          tariffId: selectedTariff,
          destinationType: openTrip ? 'open_trip' : 'standard',
          paymentMethod: 'cash',
        }),
      });
      setActiveOrder(ord);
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
      await apiFetch(`/api/orders/${activeOrder.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      setActiveOrder(null);
      initGuestSession();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handlePayDebt() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch('/api/finance/customer/debts/pay', {
        method: 'POST',
        body: JSON.stringify({ paymentMethod: 'card' }),
      });
      setUnpaidDebt(Number(res.total_unpaid || 0));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!splashReady) {
    return (
      <div className="h-screen w-screen bg-amber-300 flex flex-col items-center justify-center p-6">
        <div className="animate-yagona-zoom flex flex-col items-center gap-4">
          <div className="h-20 w-20 rounded-2xl bg-slate-900 text-amber-300 flex items-center justify-center shadow-lg">
            <MIcon name="local_taxi" className="text-[44px]" />
          </div>
          <div className="text-2xl font-medium text-slate-900 tracking-tight">YAGONA TAXI</div>
          <div className="flex items-center gap-2 text-xs text-slate-800">
            <span className="h-4 w-4 rounded-full border-2 border-slate-900 border-t-transparent animate-spin" />
            <span>Yuklanmoqda...</span>
          </div>
        </div>
      </div>
    );
  }

  const activeTariffObj = tariffs.find((t) => t.id === selectedTariff);

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 relative overflow-hidden">
      {!online && (
        <div className="bg-rose-600 text-white text-xs text-center py-1.5 px-3 z-50">
          Internet aloqasi mavjud emas. Tarmoqni tekshiring.
        </div>
      )}

      {/* Map Container */}
      <div className="flex-1 relative">
        <TaxiMap
          center={pickup ? [pickup.lat, pickup.lng] : [41.3111, 69.2797]}
          pickup={pickup}
          dropoff={openTrip ? null : dropoff}
          activeDriver={
            liveDriverPos
              ? { lat: liveDriverPos.lat, lng: liveDriverPos.lng, label: 'Haydovchi' }
              : null
          }
          showApproachLine={Boolean(
            activeOrder && ['accepted', 'arriving'].includes(activeOrder.status),
          )}
          routes={estimate?.routes || []}
          nearbyDrivers={activeOrder ? [] : nearbyDrivers}
          onMapClick={(lat, lng) => {
            if (activeOrder) return;
            if (mapSelectTarget === 'pickup' || !pickup) {
              setPickup({ address: `Tanlangan nuqta (${lat}, ${lng})`, lat, lng });
              setMapSelectTarget('dropoff');
            } else {
              selectDestination({ address: `Borish manzili (${lat}, ${lng})`, lat, lng });
            }
          }}
        />

        {/* Floating Top Search Bar (Yandex-style) */}
        {!activeOrder && (
          <div className="absolute top-3 left-3 right-3 z-[450] flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex-1 bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-md flex items-center gap-2.5 text-left"
            >
              <MIcon name="search" className="text-[20px] text-amber-500" />
              <span className="text-sm text-slate-700 truncate">
                {dropoff ? dropoff.address : 'Qayerga boramiz?'}
              </span>
            </button>
            <button
              type="button"
              onClick={detectGpsLocation}
              aria-label="Joylashuvni aniqlash"
              className="h-11 w-11 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-md flex items-center justify-center text-blue-600"
            >
              <MIcon name="my_location" className="text-[20px]" />
            </button>
          </div>
        )}
      </div>

      {/* Address Search Drawer */}
      {searchOpen && (
        <div className="fixed inset-0 bg-white z-[600] flex flex-col p-4 space-y-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="p-2 rounded-lg bg-slate-100 text-slate-700"
            >
              <MIcon name="arrow_back" className="text-[20px]" />
            </button>
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Manzil nomini yozing..."
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-100 text-sm outline-none"
            />
          </div>

          {/* Favorites: Uy / Ish */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                if (favPlaces.home) selectDestination(favPlaces.home);
                else if (dropoff) saveFavorite('home', dropoff);
              }}
              className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-left"
            >
              <MIcon name="home" className="text-[18px] text-blue-600" />
              <div className="truncate">
                <div className="font-medium text-slate-900">Uy</div>
                <div className="text-[11px] text-slate-500 truncate">
                  {favPlaces.home ? favPlaces.home.address : 'Saqlash uchun belgilang'}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                if (favPlaces.work) selectDestination(favPlaces.work);
                else if (dropoff) saveFavorite('work', dropoff);
              }}
              className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-left"
            >
              <MIcon name="work" className="text-[18px] text-amber-600" />
              <div className="truncate">
                <div className="font-medium text-slate-900">Ish</div>
                <div className="text-[11px] text-slate-500 truncate">
                  {favPlaces.work ? favPlaces.work.address : 'Saqlash uchun belgilang'}
                </div>
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setMapSelectTarget('dropoff');
            }}
            className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 text-xs font-medium flex items-center gap-2"
          >
            <MIcon name="pin_drop" className="text-[18px]" />
            Xarita orqali tanlash
          </button>

          <div className="flex-1 overflow-y-auto space-y-1.5 text-xs">
            {searchingAddr && <div className="text-slate-500 p-2">Qidirilmoqda...</div>}
            {searchResults.map((r, i) => (
              <button
                key={`${r.lat}_${r.lng}_${i}`}
                type="button"
                onClick={() => selectDestination({ address: r.name, lat: r.lat, lng: r.lng })}
                className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-left flex items-center gap-2.5"
              >
                <MIcon name="location_on" className="text-[18px] text-slate-500" />
                <span className="text-slate-900">{r.name}</span>
              </button>
            ))}
            {searchQuery.trim().length < 2 &&
              recentPlaces.map((r, i) => (
                <button
                  key={`rec_${i}`}
                  type="button"
                  onClick={() => selectDestination(r)}
                  className="w-full p-3 rounded-xl bg-white border border-slate-200 text-left flex items-center gap-2.5"
                >
                  <MIcon name="history" className="text-[18px] text-slate-400" />
                  <span className="text-slate-800 truncate">{r.address}</span>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Bottom Sheet */}
      <div className="bg-white/95 backdrop-blur-md border-t border-slate-200/80 rounded-t-2xl shadow-lg p-4 space-y-3 z-30 max-h-[55vh] overflow-y-auto">
        {gpsHint && !activeOrder && (
          <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
            <span>{gpsHint}</span>
            <button
              type="button"
              onClick={detectGpsLocation}
              className="px-2.5 py-1 rounded bg-amber-300 text-slate-900 font-medium shrink-0"
            >
              Qayta urinish
            </button>
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => initGuestSession()}
              className="px-2.5 py-1 rounded bg-rose-600 text-white font-medium shrink-0"
            >
              Qayta urinish
            </button>
          </div>
        )}

        {!activeOrder ? (
          <>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setMapSelectTarget('pickup')}
                className={`p-2.5 rounded-lg border text-left ${
                  mapSelectTarget === 'pickup'
                    ? 'bg-emerald-50 border-emerald-300'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="text-[10px] text-slate-500 uppercase">Olib ketish (A)</div>
                <div className="truncate font-medium text-slate-900">
                  {pickup
                    ? pickup.address
                    : gpsStatus === 'checking'
                      ? 'GPS aniqlanmoqda...'
                      : 'Xaritadan tanlang'}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="p-2.5 rounded-lg border bg-slate-50 border-slate-200 text-left"
              >
                <div className="text-[10px] text-slate-500 uppercase">Borish manzili (B)</div>
                <div className="truncate font-medium text-slate-900">
                  {openTrip ? 'Erkin yo‘nalish' : dropoff ? dropoff.address : 'Qayerga boramiz?'}
                </div>
              </button>
            </div>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setOpenTrip(!openTrip)}
                className={`px-3 py-1.5 rounded-lg border font-medium ${
                  openTrip
                    ? 'bg-blue-50 border-blue-300 text-blue-700'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                {openTrip ? 'Erkin yo‘nalish tanlandi' : 'Manzilni keyin aytaman'}
              </button>
              {estimate && !openTrip && (
                <span className="text-blue-700 font-medium">
                  {estimate.distanceKm} km • ~{estimate.durationMin} daq
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {tariffs.map((tar) => (
                <button
                  key={tar.id}
                  type="button"
                  onClick={() => setSelectedTariff(tar.id)}
                  className={`p-2.5 rounded-lg border text-left text-xs ${
                    selectedTariff === tar.id
                      ? 'bg-amber-50 border-amber-400 text-slate-900'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{tar.name}</span>
                    <MIcon name="directions_car" className="text-[16px] text-amber-600" />
                  </div>
                  <div className="text-sm font-medium text-slate-900 mt-0.5">
                    {formatSum(
                      !openTrip && estimate && tar.id === selectedTariff
                        ? estimate.estimatedPrice
                        : tar.base_fare,
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Kutish: {formatSum(tar.wait_rate_per_min)}/daq
                  </div>
                </button>
              ))}
            </div>

            {activeTariffObj && (
              <div className="text-[11px] text-slate-500 flex justify-between px-1">
                <span>Boshlang‘ich: {formatSum(activeTariffObj.base_fare)}</span>
                <span>1 km: {formatSum(activeTariffObj.per_km_rate)}</span>
                <span>Bepul kutish: 60 s</span>
              </div>
            )}

            {unpaidDebt > 0 && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 space-y-2 text-xs">
                <div className="font-medium text-rose-800">
                  To‘lanmagan kutish qarzingiz: {formatSum(unpaidDebt)}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePayDebt}
                  className="w-full py-2 rounded-lg bg-rose-600 text-white font-medium"
                >
                  Qarzni to‘lash ({formatSum(unpaidDebt)})
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={busy || !pickup || (!openTrip && !dropoff) || unpaidDebt > 0}
              onClick={handleCreateOrder}
              className="w-full py-3 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-medium text-sm disabled:opacity-50"
            >
              Taksi chaqirish
            </button>
          </>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
              <div className="text-[11px] text-amber-800 uppercase">Buyurtma #{activeOrder.id}</div>
              <div className="text-base font-medium text-slate-900">
                {activeOrder.status === 'searching' && 'Eng yaqin haydovchi qidirilmoqda...'}
                {activeOrder.status === 'accepted' && 'Haydovchi yo‘lga chiqdi'}
                {activeOrder.status === 'arriving' && 'Haydovchi siz tomonga kelmoqda'}
                {['arrived', 'waiting'].includes(activeOrder.status) && 'Haydovchi yetib keldi'}
                {activeOrder.status === 'in_progress' && 'Safar davom etmoqda'}
                {activeOrder.status === 'completed' && 'Safar yakunlandi'}
              </div>
              {activeOrder.driver_first_name && (
                <div className="text-slate-700 pt-1">
                  {activeOrder.driver_first_name} • {activeOrder.vehicle_brand}{' '}
                  {activeOrder.vehicle_model} ({activeOrder.vehicle_color}) •{' '}
                  <span className="font-mono">{activeOrder.vehicle_plate}</span>
                </div>
              )}
              {['arrived', 'waiting'].includes(activeOrder.status) && (
                <div className="pt-1">
                  {waitCountdown > 0 ? (
                    <div className="text-emerald-700 font-medium">
                      Bepul kutish: {waitCountdown} soniya
                    </div>
                  ) : (
                    <div className="flex justify-between text-rose-700 bg-rose-50 px-2.5 py-1.5 rounded border border-rose-200 font-medium">
                      <span>Pullik kutish ({paidWaitInfo.seconds} s)</span>
                      <span>{formatSum(paidWaitInfo.charge)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {activeOrder.status === 'in_progress' && liveMeter && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex justify-between">
                <div>
                  <div className="text-[11px] text-emerald-700">Joriy narx</div>
                  <div className="text-lg font-medium text-slate-900">
                    {formatSum(liveMeter.currentPrice)}
                  </div>
                </div>
                <div className="text-right font-medium text-emerald-700">
                  {liveMeter.distanceKm.toFixed(2)} km
                </div>
              </div>
            )}

            {activeOrder.status === 'completed' ? (
              <div className="space-y-2">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex justify-between text-sm font-medium">
                  <span>Yakuniy to‘lov (naqd):</span>
                  <span className="text-blue-600">
                    {formatSum(activeOrder.payment_amount ?? activeOrder.trip_final_price)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveOrder(null)}
                  className="w-full py-2.5 rounded-lg bg-blue-600 text-white font-medium"
                >
                  Yangi buyurtma berish
                </button>
              </div>
            ) : (
              !['in_progress'].includes(activeOrder.status) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelOrder}
                  className="w-full py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium"
                >
                  Buyurtmani bekor qilish
                </button>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}
