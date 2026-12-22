import { useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import {
  apiFetch,
  createSocket,
  formatSum,
  getApiBase,
  getOrCreateDeviceId,
  setApiBaseOverride,
  setGuestToken,
} from './lib/api';
import { MapDriver, TaxiMap } from './components/TaxiMap';
import { BrandIntroScreen } from './components/BrandIntroScreen';
import { MIcon } from './components/MIcon';

interface Place {
  address: string;
  lat: number;
  lng: number;
}

const RECENT_KEY = 'yagona_recent_places';
const FAV_KEY = 'yagona_fav_places';
const PHONE_KEY = 'yagona_customer_phone';

function speakUz(text: string) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.14);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.46);
    }
  } catch {
    // ignore audio errors
  }
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      const uzVoice = voices.find((v) => v.lang?.toLowerCase().startsWith('uz'));
      if (uzVoice) {
        utt.voice = uzVoice;
        utt.lang = uzVoice.lang;
      }
      utt.rate = 0.95;
      window.speechSynthesis.speak(utt);
    }
  } catch {
    // ignore tts errors
  }
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  searching: 'Qidirilmoqda',
  accepted: 'Qabul qilindi',
  arriving: 'Kelmoqda',
  arrived: 'Kutishda',
  waiting: 'Kutishda',
  in_progress: 'Safarda',
  completed: 'Yakunlandi',
  cancelled: 'Bekor qilindi',
};

function isPlaceholderTashkent(lat?: number | null, lng?: number | null, pickup?: Place | null): boolean {
  if (lat == null || lng == null) return true;
  const nearTashkent = Math.abs(lat - 41.3111) < 0.0005 && Math.abs(lng - 69.2797) < 0.0005;
  if (!nearTashkent || !pickup) return false;
  const dLat = Math.abs(pickup.lat - 41.3111);
  const dLng = Math.abs(pickup.lng - 69.2797);
  return dLat > 0.45 || dLng > 0.45;
}

export default function App() {
  const [splashReady, setSplashReady] = useState(false);
  const [minSplashDone, setMinSplashDone] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [socket, setSocket] = useState<Socket | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTab, setMenuTab] = useState<'main' | 'history' | 'help'>('main');
  const [myOrders, setMyOrders] = useState<any[]>([]);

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
  const [approachRoute, setApproachRoute] = useState<Array<[number, number]> | undefined>(undefined);
  const [customerPhone, setCustomerPhone] = useState<string>(() => localStorage.getItem(PHONE_KEY) || '');
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState<string>(() => localStorage.getItem(PHONE_KEY) || '+998');
  const [arrivalBanner, setArrivalBanner] = useState<string | null>(null);
  const announcedRef = useRef<{ orderId?: string; accepted?: boolean; arrived?: boolean; completed?: boolean }>({});
  const pickupRef = useRef<Place | null>(null);
  const lastApproachRef = useRef<{ orderId?: string; status?: string; lat?: number; lng?: number }>({});
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatErr, setChatErr] = useState<string | null>(null);
  const [unreadChat, setUnreadChat] = useState(0);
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
  const [serverUrl, setServerUrl] = useState(() => getApiBase());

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
      apiFetch('/api/orders/my').then(setMyOrders).catch(() => {});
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
    pickupRef.current = pickup;
  }, [pickup]);

  useEffect(() => {
    if (!socket) return;
    const onOrderUpdated = (ord: any) => {
      if (!ord || ord.status === 'cancelled') {
        setActiveOrder(null);
        setLiveDriverPos(null);
        setLiveMeter(null);
        return;
      }
      setActiveOrder(ord);
      if (ord.driver_lat && ord.driver_lng && !isPlaceholderTashkent(ord.driver_lat, ord.driver_lng, pickupRef.current)) {
        setLiveDriverPos({ lat: ord.driver_lat, lng: ord.driver_lng });
      }
    };
    const onDriverLoc = (p: any) => {
      if (!isPlaceholderTashkent(p.lat, p.lng, pickupRef.current)) {
        setLiveDriverPos({ lat: p.lat, lng: p.lng });
      }
    };
    const onTripMeter = (p: any) => setLiveMeter(p);
    const onChatMsg = (msg: any) => {
      if (!msg) return;
      setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      if (msg.sender_role !== 'customer') {
        setUnreadChat((u) => (chatOpen ? 0 : u + 1));
        speakUz('Haydovchidan yangi xabar');
      }
    };

    socket.on('order:updated', onOrderUpdated);
    socket.on('driver:location', onDriverLoc);
    socket.on('trip:meter', onTripMeter);
    socket.on('chat:message', onChatMsg);
    return () => {
      socket.off('order:updated', onOrderUpdated);
      socket.off('driver:location', onDriverLoc);
      socket.off('trip:meter', onTripMeter);
      socket.off('chat:message', onChatMsg);
    };
  }, [socket, chatOpen]);

  // Load and poll chat history every 2.5s for active order
  useEffect(() => {
    if (!activeOrder?.id || ['completed', 'cancelled'].includes(activeOrder.status)) {
      setChatMessages([]);
      setUnreadChat(0);
      setChatOpen(false);
      setChatErr(null);
      return;
    }
    const fetchChat = () => {
      apiFetch(`/api/orders/${activeOrder.id}/chat`)
        .then((msgs) => {
          if (!Array.isArray(msgs)) return;
          setChatMessages((prev) => {
            if (msgs.length > prev.length && !chatOpen) {
              const incoming = msgs.slice(prev.length).filter((m) => m.sender_role !== 'customer');
              if (incoming.length > 0) {
                setUnreadChat((u) => u + incoming.length);
                speakUz('Haydovchidan yangi xabar');
              }
            }
            return msgs;
          });
        })
        .catch(() => {});
    };
    fetchChat();
    const timer = setInterval(fetchChat, 2500);
    return () => clearInterval(timer);
  }, [activeOrder?.id, activeOrder?.status, chatOpen]);

  useEffect(() => {
    if (socket && activeOrder?.id) {
      socket.emit('join:order', activeOrder.id);
    }
  }, [socket, activeOrder?.id]);

  // 3s order status polling fallback on mobile network
  useEffect(() => {
    if (!activeOrder?.id || ['completed', 'cancelled'].includes(activeOrder.status)) return;
    const timer = setInterval(() => {
      apiFetch(`/api/orders/${activeOrder.id}`)
        .then((ord) => {
          if (!ord || ord.status === 'cancelled') {
            setActiveOrder(null);
            setLiveDriverPos(null);
            setLiveMeter(null);
            return;
          }
          setActiveOrder(ord);
          if (ord.driver_lat && ord.driver_lng && !isPlaceholderTashkent(ord.driver_lat, ord.driver_lng, pickup)) {
            setLiveDriverPos({ lat: ord.driver_lat, lng: ord.driver_lng });
          }
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [activeOrder?.id, activeOrder?.status, pickup?.lat, pickup?.lng]);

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

  // Announce driver arrival and trip completion with voice + banner
  useEffect(() => {
    if (!activeOrder?.id) {
      setArrivalBanner(null);
      return;
    }
    if (announcedRef.current.orderId !== activeOrder.id) {
      announcedRef.current = { orderId: activeOrder.id };
      setArrivalBanner(null);
    }
    if (['accepted', 'arriving'].includes(activeOrder.status) && !announcedRef.current.accepted) {
      announcedRef.current.accepted = true;
      speakUz('Buyurtmangiz qabul qilindi');
    }
    if (['arrived', 'waiting'].includes(activeOrder.status) && !announcedRef.current.arrived) {
      announcedRef.current.arrived = true;
      setArrivalBanner('Haydovchi yetib keldi! Avtomobil sizni kutmoqda.');
      speakUz('Haydovchi yetib keldi');
    }
    if (activeOrder.status === 'completed' && !announcedRef.current.completed) {
      announcedRef.current.completed = true;
      setArrivalBanner('Manzilga yetib keldingiz!');
      speakUz('Manzilga yetib keldingiz');
    }
  }, [activeOrder?.id, activeOrder?.status]);

  // Fetch road approach route from driver's live position to customer pickup
  useEffect(() => {
    if (
      !activeOrder ||
      !['accepted', 'arriving'].includes(activeOrder.status) ||
      !liveDriverPos ||
      !pickup
    ) {
      setApproachRoute(undefined);
      lastApproachRef.current = {};
      return;
    }
    const prev = lastApproachRef.current;
    const movedEnough =
      prev.orderId !== activeOrder.id ||
      prev.status !== activeOrder.status ||
      prev.lat == null ||
      prev.lng == null ||
      Math.abs(prev.lat - liveDriverPos.lat) > 0.0002 ||
      Math.abs(prev.lng - liveDriverPos.lng) > 0.0002;
    if (!movedEnough) return;
    lastApproachRef.current = {
      orderId: activeOrder.id,
      status: activeOrder.status,
      lat: liveDriverPos.lat,
      lng: liveDriverPos.lng,
    };
    apiFetch('/api/public/estimate', {
      method: 'POST',
      body: JSON.stringify({
        pickupLat: liveDriverPos.lat,
        pickupLng: liveDriverPos.lng,
        dropoffLat: pickup.lat,
        dropoffLng: pickup.lng,
        tariffId: activeOrder.tariff_id || 'tar_standard',
      }),
    })
      .then((res) => {
        const geom = res?.routes?.[0]?.geometry;
        if (Array.isArray(geom) && geom.length > 1) {
          setApproachRoute(geom);
        }
      })
      .catch(() => {});
  }, [activeOrder?.id, activeOrder?.status, liveDriverPos?.lat, liveDriverPos?.lng, pickup?.lat, pickup?.lng]);

  async function submitOrderWithPhone(phoneToUse: string) {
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
          customerPhone: phoneToUse,
        }),
      });
      setActiveOrder(ord);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateOrder() {
    if (!pickup) return;
    if (!customerPhone || customerPhone.replace(/\D/g, '').length < 9) {
      setPhoneInput(customerPhone || '+998');
      setPhoneModalOpen(true);
      return;
    }
    await submitOrderWithPhone(customerPhone);
  }

  async function handleCancelOrder() {
    if (!activeOrder) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/orders/${activeOrder.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: 'cancelled' }),
      });
    } catch (e: any) {
      // If already cancelled or network-recovered, still return to main screen
      if (!/allaqachon|topilmadi/i.test(String(e?.message || ''))) {
        setError(e.message);
      }
    } finally {
      setActiveOrder(null);
      setLiveDriverPos(null);
      setLiveMeter(null);
      setBusy(false);
      initGuestSession();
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
      <BrandIntroScreen
        appName="Mijoz ilovasi"
        appReady={dataReady}
        onFinish={() => setSplashReady(true)}
      />
    );
  }

  const activeTariffObj = tariffs.find((t) => t.id === selectedTariff);
  void activeTariffObj;

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#F3F4F6] text-[#0F172A] relative overflow-hidden">
      {!online && (
        <div className="bg-[#DC2626] text-white text-[12px] text-center py-2 px-3 z-50">
          Internet aloqasi mavjud emas. Tarmoqni tekshiring.
        </div>
      )}

      {/* Top Navigation Bar */}
      <header className="absolute top-3 left-3 right-3 z-[460] flex items-center gap-2">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Menyu"
          className="h-11 w-11 rounded-[12px] bg-white/95 border border-slate-200 shadow-md flex items-center justify-center text-[#0F172A]"
        >
          <MIcon name="menu" className="text-[22px]" />
        </button>

        {!activeOrder ? (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex-1 h-11 bg-white/95 border border-slate-200 rounded-[12px] px-3.5 shadow-md flex items-center gap-2.5 text-left"
          >
            <MIcon name="search" className="text-[20px] text-[#F59E0B]" />
            <span className={`text-[14px] truncate ${dropoff ? 'text-[#0F172A] font-medium' : 'text-slate-500'}`}>
              {dropoff ? dropoff.address : 'Qayerga boramiz?'}
            </span>
          </button>
        ) : (
          <div className="flex-1 h-11 bg-white/95 border border-slate-200 rounded-[12px] px-3.5 shadow-md flex items-center justify-between">
            <span className="text-[14px] font-semibold text-[#0F172A]">
              YAGONA <span className="text-[#F59E0B]">TAXI</span>
            </span>
            <span className="px-2 py-0.5 rounded-[6px] bg-[#DBEAFE] text-[#2563EB] text-[12px] font-mono font-medium">
              #{activeOrder.id.slice(-6)}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={detectGpsLocation}
          aria-label="Joylashuvni aniqlash"
          className="h-11 w-11 rounded-[12px] bg-white/95 border border-slate-200 shadow-md flex items-center justify-center text-[#2563EB]"
        >
          <MIcon name="my_location" className="text-[20px]" />
        </button>
      </header>

      {/* Single Clean Arrival / Completion Modal */}
      {arrivalBanner && (
        <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px] z-[780] flex items-center justify-center p-6">
          <div className="max-w-xs w-full bg-white border border-slate-200 rounded-[22px] p-6 text-center space-y-4 shadow-2xl">
            <div className="h-14 w-14 rounded-full bg-[#16A34A] text-white mx-auto flex items-center justify-center shadow-[0_8px_20px_rgba(22,163,74,0.35)]">
              <MIcon name="check_circle" className="text-[30px]" />
            </div>
            <div className="space-y-1">
              <div className="text-[18px] font-semibold text-[#0F172A]">{arrivalBanner}</div>
              {activeOrder?.driver_first_name && (
                <div className="text-[13px] text-slate-600">
                  {activeOrder.driver_first_name} • {activeOrder.vehicle_brand} {activeOrder.vehicle_model}
                </div>
              )}
              {activeOrder?.vehicle_plate && (
                <div className="inline-block mt-1 px-3 py-1 rounded-[8px] bg-[#0F172A] text-[#FFC107] font-mono text-[13px] font-semibold tracking-wider">
                  {activeOrder.vehicle_plate}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setArrivalBanner(null)}
              className="w-full py-3 rounded-[12px] bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold text-[15px] transition"
            >
              Tushunarli
            </button>
          </div>
        </div>
      )}

      {/* Map */}
      <div className="flex-1 min-h-0 w-full relative">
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
          approachRoute={approachRoute}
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
      </div>

      {/* Customer Menu Drawer */}
      {menuOpen && (
        <div className="fixed inset-0 bg-black/40 z-[650] flex">
          <div className="w-80 max-w-[85vw] bg-white h-full p-5 flex flex-col justify-between shadow-xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <img src="/yagona-logo.png" alt="Yagona Taxi" className="h-9 w-9 rounded-[8px] object-cover" />
                  <span className="text-[16px] font-semibold text-[#171717]">YAGONA TAXI</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="p-1.5 rounded-[8px] bg-[#F3F4F6]"
                >
                  <MIcon name="close" className="text-[20px]" />
                </button>
              </div>

              <div className="space-y-1 text-[14px]">
                {[
                  { id: 'main', label: 'Asosiy sahifa', icon: 'map' },
                  { id: 'history', label: 'Buyurtmalar tarixi', icon: 'history' },
                  { id: 'help', label: 'Yordam va aloqa', icon: 'help' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMenuTab(item.id as any);
                      if (item.id === 'main') setMenuOpen(false);
                    }}
                    className={`w-full px-3 py-2.5 rounded-[12px] flex items-center gap-3 text-left ${
                      menuTab === item.id ? 'bg-[#FFC107]/20 text-[#171717] font-medium' : 'text-[#444444]'
                    }`}
                  >
                    <MIcon name={item.icon} className="text-[20px]" />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>

              {menuTab === 'history' && (
                <div className="space-y-2 max-h-[55vh] overflow-y-auto pt-2 border-t border-[#F3F4F6]">
                  {myOrders.length === 0 ? (
                    <div className="text-[12px] text-[#444444] py-4 text-center">
                      Buyurtmalar tarixi bo‘sh
                    </div>
                  ) : (
                    myOrders.map((o) => (
                      <div key={o.id} className="p-3 rounded-[12px] bg-[#F3F4F6] text-[12px] space-y-1">
                        <div className="font-medium text-[#171717] truncate">
                          {o.pickup_address} → {o.dropoff_address}
                        </div>
                        <div className="flex justify-between text-[#444444]">
                          <span>{ORDER_STATUS_LABELS[o.status] || o.status}</span>
                          <span>{formatSum(o.payment_amount ?? o.estimated_price)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {menuTab === 'help' && (
                <div className="p-3 rounded-[12px] bg-[#F3F4F6] text-[13px] text-[#444444] space-y-2.5">
                  <div className="font-medium text-[#171717]">Qo‘llab-quvvatlash</div>
                  <p>Savol yoki murojaatlar uchun dispetcher bilan bog‘laning.</p>
                  <div className="pt-2 border-t border-black/5 space-y-1.5">
                    <div className="text-[11px] font-medium text-[#171717]">Backend server manzili</div>
                    <input
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      placeholder="https://api.yagonataxi.uz"
                      className="w-full px-2.5 py-2 rounded-[8px] bg-white border border-black/10 text-[12px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setApiBaseOverride(serverUrl);
                        setMenuOpen(false);
                        initGuestSession();
                      }}
                      className="w-full py-2 rounded-[8px] bg-[#171717] text-[#FFC107] text-[12px] font-medium"
                    >
                      Saqlash va qayta ulanish
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="text-[12px] text-[#444444]">Mehmon rejimi • Yagona Taxi</div>
          </div>
          <div className="flex-1" onClick={() => setMenuOpen(false)} />
        </div>
      )}

      {/* Address Search Drawer */}
      {searchOpen && (
        <div className="fixed inset-0 bg-white z-[600] flex flex-col p-4 space-y-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="h-11 w-11 rounded-[12px] bg-[#F3F4F6] text-[#171717] flex items-center justify-center"
            >
              <MIcon name="arrow_back" className="text-[20px]" />
            </button>
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Qayerga boramiz?"
              className="flex-1 h-11 px-3.5 rounded-[12px] bg-[#F3F4F6] text-[14px] outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 text-[13px]">
            <button
              type="button"
              onClick={() => {
                if (favPlaces.home) selectDestination(favPlaces.home);
                else if (dropoff) saveFavorite('home', dropoff);
              }}
              className="p-3 rounded-[16px] bg-[#F3F4F6] flex items-center gap-2.5 text-left"
            >
              <MIcon name="home" className="text-[20px] text-[#2878D0]" />
              <div className="truncate">
                <div className="font-medium text-[#171717]">Uy</div>
                <div className="text-[12px] text-[#444444] truncate">
                  {favPlaces.home ? favPlaces.home.address : 'Belgilash'}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                if (favPlaces.work) selectDestination(favPlaces.work);
                else if (dropoff) saveFavorite('work', dropoff);
              }}
              className="p-3 rounded-[16px] bg-[#F3F4F6] flex items-center gap-2.5 text-left"
            >
              <MIcon name="work" className="text-[20px] text-[#FFC107]" />
              <div className="truncate">
                <div className="font-medium text-[#171717]">Ish</div>
                <div className="text-[12px] text-[#444444] truncate">
                  {favPlaces.work ? favPlaces.work.address : 'Belgilash'}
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
            className="p-3 rounded-[12px] bg-[#2878D0]/10 text-[#2878D0] text-[13px] font-medium flex items-center gap-2"
          >
            <MIcon name="pin_drop" className="text-[18px]" />
            Xarita orqali tanlash
          </button>

          <div className="flex-1 overflow-y-auto space-y-2 text-[13px]">
            {searchingAddr && <div className="text-[#444444] p-2">Qidirilmoqda...</div>}
            {searchResults.map((r, i) => (
              <button
                key={`${r.lat}_${r.lng}_${i}`}
                type="button"
                onClick={() => selectDestination({ address: r.name, lat: r.lat, lng: r.lng })}
                className="w-full p-3 rounded-[12px] bg-[#F3F4F6] text-left flex items-center gap-2.5"
              >
                <MIcon name="location_on" className="text-[18px] text-[#444444]" />
                <span className="text-[#171717]">{r.name}</span>
              </button>
            ))}
            {searchQuery.trim().length < 2 &&
              recentPlaces.map((r, i) => (
                <button
                  key={`rec_${i}`}
                  type="button"
                  onClick={() => selectDestination(r)}
                  className="w-full p-3 rounded-[12px] bg-white border border-[#F3F4F6] text-left flex items-center gap-2.5"
                >
                  <MIcon name="history" className="text-[18px] text-[#444444]" />
                  <span className="text-[#171717] truncate">{r.address}</span>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Bottom Sheet (24px top radius) */}
      <div className="bg-white border-t border-slate-200 text-[#0F172A] rounded-t-[24px] shadow-[0_-10px_30px_rgba(15,23,42,0.12)] p-4 space-y-3 z-30 max-h-[56vh] overflow-y-auto">
        <div className="w-10 h-1 rounded-full bg-slate-200 mx-auto" />

        {gpsHint && !activeOrder && (
          <div className="p-3 rounded-[12px] bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] text-[12px] flex items-center justify-between gap-2">
            <span>{gpsHint}</span>
            <button
              type="button"
              onClick={detectGpsLocation}
              className="px-3 py-1.5 rounded-[8px] bg-[#FFC107] text-[#0F172A] font-medium shrink-0"
            >
              Qayta urinish
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-[12px] bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-[12px] flex items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => initGuestSession()}
              className="px-3 py-1.5 rounded-[8px] bg-[#DC2626] text-white font-medium shrink-0"
            >
              Qayta urinish
            </button>
          </div>
        )}

        {!activeOrder ? (
          <>
            <div className="space-y-2 text-[13px]">
              <button
                type="button"
                onClick={() => setMapSelectTarget('pickup')}
                className={`w-full p-3 rounded-[12px] text-left flex items-center gap-2.5 border transition ${
                  mapSelectTarget === 'pickup'
                    ? 'bg-[#ECFDF5] border-[#22C55E]'
                    : 'bg-[#F8FAFC] border-slate-200'
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A] shrink-0" />
                <div className="truncate flex-1">
                  <div className="text-[11px] text-slate-500">Qayerdan?</div>
                  <div className="font-medium text-[#0F172A] truncate">
                    {pickup
                      ? pickup.address
                      : gpsStatus === 'checking'
                        ? 'Joylashuv aniqlanmoqda...'
                        : 'Xaritadan tanlang'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="w-full p-3 rounded-[12px] bg-[#F8FAFC] border border-slate-200 text-left flex items-center gap-2.5"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-[#FFC107] shrink-0" />
                <div className="truncate flex-1">
                  <div className="text-[11px] text-slate-500">Qayerga boramiz?</div>
                  <div className={`font-medium truncate ${openTrip || dropoff ? 'text-[#0F172A]' : 'text-slate-500'}`}>
                    {openTrip ? 'Erkin yo‘nalish' : dropoff ? dropoff.address : 'Manzilni tanlang'}
                  </div>
                </div>
              </button>
            </div>

            <div className="flex items-center justify-between text-[12px]">
              <button
                type="button"
                onClick={() => setOpenTrip(!openTrip)}
                className={`px-3 py-1.5 rounded-[8px] font-medium border transition ${
                  openTrip
                    ? 'bg-[#DBEAFE] border-[#93C5FD] text-[#1D4ED8]'
                    : 'bg-[#F8FAFC] border-slate-200 text-slate-600'
                }`}
              >
                {openTrip ? 'Erkin yo‘nalish' : 'Manzilni keyin aytaman'}
              </button>
              {estimate && !openTrip && (
                <span className="text-[#D97706] font-semibold tabular-nums">
                  {estimate.distanceKm} km • ~{estimate.durationMin} daq
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(() => {
                const baseList = [
                  tariffs.find((t) => t.id === 'tar_standard') || {
                    id: 'tar_standard',
                    name: 'Standart',
                    base_fare: 7000,
                  },
                  tariffs.find((t) => t.id === 'tar_comfort') || {
                    id: 'tar_comfort',
                    name: 'Komfort',
                    base_fare: 9500,
                  },
                  tariffs.find((t) => t.id === 'tar_business') || {
                    id: 'tar_business',
                    name: 'Biznes',
                    base_fare: 15000,
                  },
                ];
                return baseList.map((tar) => {
                  const selected = selectedTariff === tar.id;
                  const isBusiness = tar.id === 'tar_business';
                  const isComfort = tar.id === 'tar_comfort';
                  const imgSrc = isBusiness
                    ? '/tariffs/biznes-car.png'
                    : isComfort
                      ? '/tariffs/komfort-car.png'
                      : '/tariffs/standart-car.png';
                  return (
                    <button
                      key={tar.id}
                      type="button"
                      onClick={() => setSelectedTariff(tar.id)}
                      className={`px-2 py-2 rounded-[14px] text-center transition border ${
                        selected
                          ? isBusiness
                            ? 'bg-slate-100 text-[#0F172A] border-slate-400 ring-1 ring-slate-300'
                            : 'bg-[#FFFBEB] border-[#FFC107] ring-1 ring-[#FFC107] text-[#0F172A]'
                          : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A]'
                      }`}
                    >
                      <div className="h-10 flex items-center justify-center mb-1">
                        <img
                          src={imgSrc}
                          alt={tar.name}
                          className={`h-10 w-auto max-w-full object-contain ${isBusiness ? 'opacity-65' : ''}`}
                        />
                      </div>
                      <div className="text-[12px] font-medium leading-tight text-[#0F172A]">
                        {tar.name}
                      </div>
                      {isBusiness ? (
                        <div className="text-[10px] font-medium mt-0.5 leading-tight text-[#DC2626]">
                          Mavjud emas
                        </div>
                      ) : (
                        <div className={`text-[12px] font-semibold mt-0.5 leading-tight tabular-nums ${selected ? 'text-[#B45309]' : 'text-slate-700'}`}>
                          {formatSum(
                            !openTrip && estimate && selected ? estimate.estimatedPrice : tar.base_fare,
                          )}
                        </div>
                      )}
                    </button>
                  );
                });
              })()}
            </div>

            {selectedTariff === 'tar_business' && (
              <div className="px-3 py-2 rounded-[12px] bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-[12px] font-medium text-center">
                Hozirda Biznes tarifi mavjud emas
              </div>
            )}

            {unpaidDebt > 0 && (
              <div className="p-3 rounded-[16px] bg-[#FEF2F2] border border-[#FECACA] space-y-2 text-[13px]">
                <div className="font-medium text-[#DC2626]">
                  To‘lanmagan kutish qarzi: {formatSum(unpaidDebt)}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePayDebt}
                  className="w-full py-2.5 rounded-[12px] bg-[#DC2626] text-white font-medium"
                >
                  Qarzni to‘lash ({formatSum(unpaidDebt)})
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={busy || !pickup || (!openTrip && !dropoff) || unpaidDebt > 0 || selectedTariff === 'tar_business'}
              onClick={handleCreateOrder}
              className="w-full py-3.5 rounded-[12px] bg-[#FFC107] hover:bg-[#F59E0B] text-[#0F172A] font-semibold text-[15px] disabled:opacity-50 shadow-xs transition"
            >
              {selectedTariff === 'tar_business' ? 'BIZNES HOZIRDA MAVJUD EMAS' : 'TAKSI CHAQIRISH'}
            </button>
          </>
        ) : (
          <div className="space-y-3">
            <div className="p-4 rounded-[18px] bg-white border border-slate-200 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[17px] font-semibold text-[#0F172A]">
                  {activeOrder.status === 'searching' && 'Haydovchi qidirilmoqda...'}
                  {activeOrder.status === 'accepted' && 'Haydovchi yo‘lga chiqdi'}
                  {activeOrder.status === 'arriving' && 'Haydovchi kelmoqda'}
                  {['arrived', 'waiting'].includes(activeOrder.status) && 'Haydovchi yetib keldi'}
                  {activeOrder.status === 'in_progress' && 'Safarda'}
                  {activeOrder.status === 'completed' && 'Manzilga yetib keldingiz'}
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-[#DBEAFE] text-[#2563EB] font-mono text-[11px] font-semibold shrink-0">
                  #{activeOrder.id.slice(-6)}
                </span>
              </div>

              {activeOrder.driver_first_name && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-[12px] bg-[#F8FAFC] border border-slate-200">
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-[#0F172A] truncate">
                      {activeOrder.driver_first_name}
                    </div>
                    <div className="text-[12px] text-slate-600 truncate">
                      {activeOrder.vehicle_brand} {activeOrder.vehicle_model} • {activeOrder.vehicle_color}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-[8px] bg-[#0F172A] text-[#FFC107] font-mono text-[12px] font-semibold tracking-wide shrink-0">
                    {activeOrder.vehicle_plate}
                  </span>
                </div>
              )}

              {activeOrder.driver_first_name && !['completed', 'cancelled'].includes(activeOrder.status) && (
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={activeOrder.driver_phone ? `tel:${activeOrder.driver_phone}` : undefined}
                    className="flex items-center justify-center gap-2 py-2.5 rounded-[12px] bg-[#DCFCE7] border border-[#BBF7D0] text-[#15803D] text-[13px] font-semibold"
                  >
                    <MIcon name="call" className="text-[17px]" />
                    <span>Qo‘ng‘iroq</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setUnreadChat(0);
                      setChatOpen(true);
                    }}
                    className="relative flex items-center justify-center gap-2 py-2.5 rounded-[12px] bg-[#F8FAFC] border border-slate-200 text-[#0F172A] text-[13px] font-semibold"
                  >
                    <MIcon name="chat" className="text-[17px] text-[#F59E0B]" />
                    <span>Xabar</span>
                    {unreadChat > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-[#DC2626] text-white text-[10px] flex items-center justify-center font-semibold">
                        {unreadChat}
                      </span>
                    )}
                  </button>
                </div>
              )}

              {['arrived', 'waiting'].includes(activeOrder.status) && (
                <div>
                  {waitCountdown > 0 ? (
                    <div className="p-2.5 rounded-[12px] bg-[#DCFCE7] border border-[#BBF7D0] text-[#15803D] text-[14px] font-semibold text-center tabular-nums">
                      Bepul kutish: {waitCountdown} soniya
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-[12px] bg-[#FEE2E2] border border-[#FECACA] text-[#B91C1C] text-[14px] font-semibold flex justify-between tabular-nums">
                      <span>Pullik kutish ({paidWaitInfo.seconds} s)</span>
                      <span>{formatSum(paidWaitInfo.charge)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {activeOrder.status === 'in_progress' && liveMeter && (
              <div className="p-4 rounded-[16px] bg-[#ECFDF5] border border-[#BBF7D0] flex justify-between items-center">
                <div>
                  <div className="text-[12px] text-[#15803D] font-medium">Joriy summa</div>
                  <div className="text-[20px] font-semibold text-[#0F172A] tabular-nums">
                    {formatSum(liveMeter.currentPrice)}
                  </div>
                </div>
                <div className="text-[15px] font-semibold text-[#16A34A] tabular-nums">
                  {liveMeter.distanceKm.toFixed(2)} km
                </div>
              </div>
            )}

            {activeOrder.status === 'completed' ? (
              <div className="space-y-2.5">
                <div className="p-4 rounded-[16px] bg-[#ECFDF5] border border-[#BBF7D0] flex justify-between items-center">
                  <span className="text-[14px] text-[#15803D] font-medium">Yakuniy to‘lov:</span>
                  <span className="text-[18px] font-semibold text-[#0F172A] tabular-nums">
                    {formatSum(activeOrder.payment_amount ?? activeOrder.trip_final_price)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveOrder(null)}
                  className="w-full py-3.5 rounded-[12px] bg-[#FFC107] hover:bg-[#F59E0B] text-[#0F172A] font-semibold text-[15px] transition"
                >
                  Yangi buyurtma berish
                </button>
              </div>
            ) : (
              activeOrder.status !== 'in_progress' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelOrder}
                  className="w-full py-3.5 rounded-[12px] bg-[#DC2626] hover:bg-[#B91C1C] text-white font-semibold text-[14px] shadow-xs transition disabled:opacity-50"
                >
                  Buyurtmani bekor qilish
                </button>
              )
            )}
          </div>
        )}
      </div>

      {/* Customer Order Chat Modal */}
      {chatOpen && activeOrder && (
        <div className="fixed inset-0 bg-slate-900/45 z-[820] flex items-end justify-center">
          <div className="bg-white border-t border-slate-200 w-full max-w-md rounded-t-[24px] p-4 space-y-3 h-[68dvh] flex flex-col shadow-2xl text-[#0F172A]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="font-semibold text-[15px] text-[#0F172A] flex items-center gap-2">
                <MIcon name="chat" className="text-[18px] text-[#F59E0B]" />
                <span>Haydovchi bilan chat</span>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="p-1.5 rounded-full bg-slate-100 text-slate-600"
              >
                <MIcon name="close" className="text-[18px]" />
              </button>
            </div>
            {chatErr && (
              <div className="px-3 py-2 rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-[12px]">
                {chatErr}
              </div>
            )}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {chatMessages.length === 0 ? (
                <div className="text-center text-[13px] text-slate-500 pt-10">
                  Hozircha xabarlar yo‘q
                </div>
              ) : (
                chatMessages.map((m) => {
                  const mine = m.sender_role === 'customer';
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[80%] px-3 py-2 rounded-[14px] text-[13px] ${
                          mine
                            ? 'bg-[#FFC107] text-[#0F172A] font-medium'
                            : 'bg-[#F1F5F9] text-[#0F172A] border border-slate-200'
                        }`}
                      >
                        {m.message}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const text = chatInput.trim();
                if (!text) return;
                setChatErr(null);
                setChatInput('');
                try {
                  const msg = await apiFetch(`/api/orders/${activeOrder.id}/chat`, {
                    method: 'POST',
                    body: JSON.stringify({ message: text }),
                  });
                  if (msg?.id) {
                    setChatMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
                  }
                } catch (err: any) {
                  setChatErr(err?.message || 'Xabar yuborilmadi');
                  setChatInput(text);
                }
              }}
              className="flex items-center gap-2 pt-2 border-t border-slate-200"
            >
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Xabar yozing..."
                className="flex-1 px-3.5 py-2.5 rounded-[12px] bg-[#F8FAFC] border border-slate-200 text-[14px] text-[#0F172A] placeholder-slate-400 outline-none focus:border-[#FFC107]"
              />
              <button
                type="submit"
                className="h-10 w-10 rounded-[12px] bg-[#FFC107] text-[#0F172A] flex items-center justify-center shrink-0"
              >
                <MIcon name="send" className="text-[18px]" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* First-time Phone Number Modal */}
      {phoneModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[800] flex items-center justify-center p-5">
          <div className="max-w-sm w-full bg-white rounded-[20px] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="text-[17px] font-semibold text-[#171717]">Telefon raqamingiz</div>
              <button
                type="button"
                onClick={() => setPhoneModalOpen(false)}
                className="p-1 text-[#444444]"
              >
                <MIcon name="close" className="text-[20px]" />
              </button>
            </div>
            <p className="text-[13px] text-[#444444]">
              Haydovchi siz bilan bog‘lanishi uchun ishlayotgan telefon raqamingizni kiriting:
            </p>
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+998 90 123 45 67"
              className="w-full px-3.5 py-3 rounded-[12px] bg-[#F3F4F6] text-[15px] text-[#171717] outline-none"
              autoFocus
            />
            <button
              type="button"
              onClick={async () => {
                const cleaned = phoneInput.trim().replace(/[^\d+]/g, '');
                if (cleaned.replace(/\D/g, '').length < 9) {
                  setError('To‘g‘ri telefon raqamini kiriting (masalan: +998901234567)');
                  return;
                }
                localStorage.setItem(PHONE_KEY, cleaned);
                setCustomerPhone(cleaned);
                setPhoneModalOpen(false);
                await submitOrderWithPhone(cleaned);
              }}
              className="w-full py-3.5 rounded-[12px] bg-[#FFC107] text-[#171717] font-semibold text-[15px]"
            >
              Tasdiqlash va taksi chaqirish
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
