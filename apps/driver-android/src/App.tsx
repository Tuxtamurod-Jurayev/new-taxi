import { useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import {
  apiFetch,
  createSocket,
  formatSum,
  getApiBase,
  getOrCreateDeviceId,
  getRefreshToken,
  setApiBaseOverride,
  setSessionTokens,
} from './lib/api';
import { BrandIntroScreen } from './components/BrandIntroScreen';
import { DriverMap, LatLng } from './components/DriverMap';
import { MIcon } from './components/MIcon';

const STATUS_LABELS: Record<string, string> = {
  searching: 'Qidirilmoqda',
  accepted: 'Qabul qilindi',
  arriving: 'Kelmoqda',
  arrived: 'Yetib keldi',
  waiting: 'Kutishda',
  in_progress: 'Safarda',
  completed: 'Yakunlandi',
  cancelled: 'Bekor qilindi',
};

function shortAddr(addr?: string): string {
  if (!addr) return 'Ochiq yo‘nalish';
  const cleaned = addr
    .replace(/,?\s*O['‘`]zbekiston/gi, '')
    .replace(/,?\s*Uzbekistan/gi, '')
    .trim();
  const parts = cleaned.split(',').map((s) => s.trim()).filter(Boolean);
  return parts.slice(0, 2).join(', ') || cleaned;
}

function speakUz(text: string) {
  try {
    navigator.vibrate?.([220, 100, 220]);
  } catch {
    // ignore
  }
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.setValueAtTime(980, now + 0.14);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);
    }
  } catch {
    // ignore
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
    // ignore
  }
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [auth, setAuth] = useState<any | null>(null);
  const [expiredState, setExpiredState] = useState<{
    message: string;
    adminContact: any;
  } | null>(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showServerCfg, setShowServerCfg] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getApiBase());
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [socket, setSocket] = useState<Socket | null>(null);
  const [tab, setTab] = useState<'home' | 'wallet' | 'profile'>('home');
  const [isOnline, setIsOnline] = useState(false);
  const [driverStats, setDriverStats] = useState<any | null>(null);
  const [preferredTariff, setPreferredTariff] = useState<'all' | 'tar_standard' | 'tar_comfort' | 'tar_business'>('all');
  const [driverPos, setDriverPos] = useState<LatLng | null>(null);
  const [routeGeometry, setRouteGeometry] = useState<Array<[number, number]> | undefined>(undefined);
  const [walletData, setWalletData] = useState<any | null>(null);
  const [availableOrders, setAvailableOrders] = useState<any[]>([]);
  const [completedOrders, setCompletedOrders] = useState<any[]>([]);
  const [activeOrder, setActiveOrder] = useState<any | null>(null);
  const [liveMeter, setLiveMeter] = useState<{ distanceKm: number; currentPrice: number; durationSeconds: number } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatErr, setChatErr] = useState<string | null>(null);
  const [unreadChat, setUnreadChat] = useState(0);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const [waitCountdown, setWaitCountdown] = useState(60);
  const [paidWaitInfo, setPaidWaitInfo] = useState({ seconds: 0, charge: 0 });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const rt = getRefreshToken();
    if (!rt) {
      setBooting(false);
      return;
    }
    apiFetch('/api/auth/driver-refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: rt, deviceId: getOrCreateDeviceId() }),
    })
      .then((res) => {
        setSessionTokens(res.token);
        setAuth(res);
      })
      .catch((err: any) => {
        setSessionTokens(null, null);
        if (err.code === 'SESSION_EXPIRED_CONTACT_ADMIN') {
          setExpiredState({
            message: err.message,
            adminContact: err.adminContact || {
              support_phone: '+998901000001',
              telegram_url: 'https://t.me/yagonataxi_admin',
            },
          });
        }
      })
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!auth?.token) {
      socket?.disconnect();
      setSocket(null);
      return;
    }
    const s = createSocket(auth.token);
    setSocket(s);
    loadDriverState();
    return () => {
      s.disconnect();
    };
  }, [auth?.user?.id]);

  async function loadDriverState() {
    try {
      setError(null);
      const [statsRes, walRes, availRes, myRes] = await Promise.allSettled([
        apiFetch('/api/driver/stats'),
        apiFetch('/api/finance/wallet'),
        apiFetch('/api/orders/available'),
        apiFetch('/api/orders/my'),
      ]);
      if (statsRes.status === 'fulfilled') {
        const drvStats = statsRes.value;
        setIsOnline(Boolean(drvStats?.is_online));
        setDriverStats(drvStats);
        if (drvStats?.preferred_tariff) {
          setPreferredTariff(drvStats.preferred_tariff);
        }
      }
      if (walRes.status === 'fulfilled') {
        setWalletData(walRes.value);
      }
      if (availRes.status === 'fulfilled') {
        setAvailableOrders(availRes.value || []);
      }
      if (myRes.status === 'fulfilled') {
        const myOrds = myRes.value || [];
        setCompletedOrders(myOrds.filter((o: any) => o.status === 'completed'));
        const cur = myOrds.find((o: any) => !['completed', 'cancelled'].includes(o.status));
        if (cur) setActiveOrder(cur);
      }
      const firstErr = [statsRes, walRes, availRes, myRes].find((r) => r.status === 'rejected') as
        | PromiseRejectedResult
        | undefined;
      if (firstErr) {
        setError(firstErr.reason?.message || 'Server bilan ulanishda xatolik');
      }
    } catch (e: any) {
      setError(e.message);
    }
  }

  function handleReconnect() {
    setError(null);
    if (socket && !socket.connected) {
      socket.connect();
    }
    loadDriverState();
  }

  // Join active order socket room
  useEffect(() => {
    if (socket && activeOrder?.id) {
      socket.emit('join:order', activeOrder.id);
    }
  }, [socket, activeOrder?.id]);

  // Real-time GPS watch when online or on an active trip
  useEffect(() => {
    if (!auth?.token || (!isOnline && !activeOrder)) return;
    if (!navigator.geolocation) return;

    const sendCoords = (pos: GeolocationPosition) => {
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const accuracy = Math.round(pos.coords.accuracy || 10);
      const heading = Math.round(pos.coords.heading || 0);
      const speed = Number(pos.coords.speed || 0);
      setDriverPos({ lat, lng });

      apiFetch('/api/driver/location', {
        method: 'POST',
        body: JSON.stringify({ lat, lng, heading, accuracy, speed }),
      }).catch(() => {});

      if (activeOrder?.id && activeOrder.status === 'in_progress') {
        const endpoint = activeOrder.trip_id
          ? `/api/orders/trips/${activeOrder.trip_id}/locations/sync`
          : `/api/orders/${activeOrder.id}/locations`;
        apiFetch(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            points: [
              {
                lat,
                lng,
                accuracy,
                recordedAt: new Date().toISOString(),
              },
            ],
          }),
        })
          .then((res) => {
            if (res && typeof res.distanceKm === 'number') {
              setLiveMeter({
                distanceKm: res.distanceKm,
                currentPrice: res.currentPrice ?? 0,
                durationSeconds: res.durationSeconds ?? 0,
              });
            }
          })
          .catch(() => {});
      }
    };

    navigator.geolocation.getCurrentPosition(sendCoords, () => {}, {
      enableHighAccuracy: true,
      timeout: 8000,
    });

    const watchId = navigator.geolocation.watchPosition(sendCoords, () => {}, {
      enableHighAccuracy: true,
      maximumAge: 4000,
      timeout: 10000,
    });
    return () => navigator.geolocation.clearWatch(watchId);
  }, [auth?.token, isOnline, activeOrder?.id, activeOrder?.status]);

  // 5s polling fallback for available orders when online (with voice alert for new orders)
  useEffect(() => {
    if (!auth?.token || !isOnline || activeOrder) return;
    const timer = setInterval(() => {
      apiFetch('/api/orders/available')
        .then((list: any[]) => {
          const arr = Array.isArray(list) ? list : [];
          let hasBrandNew = false;
          for (const o of arr) {
            if (!seenOrderIdsRef.current.has(o.id)) {
              seenOrderIdsRef.current.add(o.id);
              hasBrandNew = true;
            }
          }
          if (hasBrandNew) speakUz('Yangi buyurtma keldi');
          setAvailableOrders(arr);
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [auth?.token, isOnline, activeOrder?.id]);

  // Load and poll chat messages every 2.5s while active order exists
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
              const incoming = msgs.slice(prev.length).filter((m) => m.sender_role !== 'driver');
              if (incoming.length > 0) {
                setUnreadChat((u) => u + incoming.length);
                speakUz('Mijozdan yangi xabar');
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
    if (!socket) return;
    const onNewOrder = (ord: any) => {
      if (preferredTariff !== 'all' && ord.tariff_id && ord.tariff_id !== preferredTariff) {
        return;
      }
      if (!seenOrderIdsRef.current.has(ord.id)) {
        seenOrderIdsRef.current.add(ord.id);
        speakUz('Yangi buyurtma keldi');
      }
      setAvailableOrders((prev) =>
        prev.some((x) => x.id === ord.id) ? prev : [ord, ...prev],
      );
    };
    const onExpired = ({ orderId }: { orderId: string }) => {
      setAvailableOrders((prev) => prev.filter((x) => x.id !== orderId));
    };
    const onClosed = ({ orderId }: { orderId: string }) => {
      setAvailableOrders((prev) => prev.filter((x) => x.id !== orderId));
    };
    const onUpdated = (ord: any) => {
      setActiveOrder((prev: any) => (!prev || prev.id === ord.id ? ord : prev));
    };
    const onTripMeter = (p: any) => {
      if (p && typeof p.distanceKm === 'number') setLiveMeter(p);
    };
    const onChatMsg = (msg: any) => {
      if (!msg) return;
      setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      if (msg.sender_role !== 'driver') {
        setUnreadChat((u) => (chatOpen ? 0 : u + 1));
        speakUz('Mijozdan yangi xabar');
      }
    };

    const onConnect = () => {
      setError(null);
      loadDriverState();
    };
    socket.on('connect', onConnect);
    socket.on('order:new', onNewOrder);
    socket.on('order:offer_expired', onExpired);
    socket.on('order:closed', onClosed);
    socket.on('order:updated', onUpdated);
    socket.on('trip:meter', onTripMeter);
    socket.on('chat:message', onChatMsg);
    window.addEventListener('online', handleReconnect);
    return () => {
      socket.off('connect', onConnect);
      socket.off('order:new', onNewOrder);
      socket.off('order:offer_expired', onExpired);
      socket.off('order:closed', onClosed);
      socket.off('order:updated', onUpdated);
      socket.off('trip:meter', onTripMeter);
      socket.off('chat:message', onChatMsg);
      window.removeEventListener('online', handleReconnect);
    };
  }, [socket, preferredTariff, chatOpen]);

  // Fetch road route for active order: driver -> pickup (before trip) or -> dropoff (during trip)
  useEffect(() => {
    if (!activeOrder || ['completed', 'cancelled'].includes(activeOrder.status)) {
      setRouteGeometry(undefined);
      return;
    }
    const isToDropoff = activeOrder.status === 'in_progress';
    const targetLat = isToDropoff ? activeOrder.dropoff_lat : activeOrder.pickup_lat;
    const targetLng = isToDropoff ? activeOrder.dropoff_lng : activeOrder.pickup_lng;
    const originLat = driverPos?.lat ?? (isToDropoff ? activeOrder.pickup_lat : activeOrder.pickup_lat);
    const originLng = driverPos?.lng ?? (isToDropoff ? activeOrder.pickup_lng : activeOrder.pickup_lng);
    if (!originLat || !originLng || !targetLat || !targetLng) {
      setRouteGeometry(undefined);
      return;
    }
    apiFetch('/api/public/estimate', {
      method: 'POST',
      body: JSON.stringify({
        pickupLat: originLat,
        pickupLng: originLng,
        dropoffLat: targetLat,
        dropoffLng: targetLng,
        tariffId: activeOrder.tariff_id || 'tar_standard',
      }),
    })
      .then((res) => {
        const geom = res?.routes?.[0]?.geometry;
        if (Array.isArray(geom) && geom.length > 1) {
          setRouteGeometry(geom);
        } else {
          setRouteGeometry(undefined);
        }
      })
      .catch(() => setRouteGeometry(undefined));
  }, [
    activeOrder?.id,
    activeOrder?.status,
    activeOrder?.pickup_lat,
    activeOrder?.pickup_lng,
    activeOrder?.dropoff_lat,
    activeOrder?.dropoff_lng,
    Boolean(driverPos),
  ]);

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

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginErr(null);
    setBusy(true);
    try {
      const res = await apiFetch('/api/auth/driver-login', {
        method: 'POST',
        body: JSON.stringify({
          username,
          password,
          deviceId: getOrCreateDeviceId(),
        }),
      });
      setSessionTokens(res.token, res.refreshToken);
      setPassword('');
      setAuth(res);
    } catch (err: any) {
      if (err.code === 'SESSION_EXPIRED_CONTACT_ADMIN') {
        setExpiredState({
          message: err.message,
          adminContact: err.adminContact || {
            support_phone: '+998901000001',
            telegram_url: 'https://t.me/yagonataxi_admin',
          },
        });
      } else {
        setLoginErr(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/driver-logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: getRefreshToken() }),
      });
    } catch {
      // ignore
    }
    setSessionTokens(null, null);
    socket?.disconnect();
    setAuth(null);
  }

  async function toggleOnline() {
    const next = !isOnline;
    await apiFetch('/api/driver/online', {
      method: 'POST',
      body: JSON.stringify({ isOnline: next }),
    });
    setIsOnline(next);
    if (next) loadDriverState();
  }

  async function acceptOrder(orderId: string) {
    setError(null);
    try {
      if (driverPos) {
        await apiFetch('/api/driver/location', {
          method: 'POST',
          body: JSON.stringify({ lat: driverPos.lat, lng: driverPos.lng, heading: 0, accuracy: 10, speed: 0 }),
        }).catch(() => {});
      }
      const ord = await apiFetch(`/api/orders/${orderId}/accept`, { method: 'POST' });
      setActiveOrder(ord);
      setAvailableOrders((prev) => prev.filter((o) => o.id !== orderId));
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function rejectOrder(orderId: string) {
    await apiFetch(`/api/orders/${orderId}/reject`, { method: 'POST' }).catch(() => {});
    setAvailableOrders((prev) => prev.filter((o) => o.id !== orderId));
  }

  async function transition(status: string) {
    if (!activeOrder) return;
    const ord = await apiFetch(`/api/orders/${activeOrder.id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    setActiveOrder(ord);
    if (status === 'completed') loadDriverState();
  }

  if (booting) {
    return (
      <BrandIntroScreen
        appName="TAXI HAYDOVCHI"
        appReady={!booting}
        onFinish={() => setBooting(false)}
      />
    );
  }

  if (expiredState) {
    const c = expiredState.adminContact || {};
    return (
      <div className="h-[100dvh] w-screen bg-[#F3F4F6] flex items-center justify-center p-6 text-[#0F172A]">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-[22px] p-6 space-y-4 text-center shadow-lg">
          <MIcon name="lock_clock" className="text-[44px] text-[#DC2626] mx-auto" />
          <div className="text-[18px] font-semibold text-[#0F172A]">Kirish muddati yakunlangan</div>
          <p className="text-[13px] text-slate-600 leading-relaxed">{expiredState.message}</p>
          <div className="space-y-2.5 pt-2">
            <a
              href={`tel:${c.support_phone || '+998901000001'}`}
              className="w-full py-3.5 rounded-[12px] bg-[#FFC107] text-[#0F172A] font-semibold text-[14px] flex items-center justify-center gap-2"
            >
              <MIcon name="call" className="text-[18px]" />
              ADMIN BILAN BOG‘LANISH
            </a>
            {c.telegram_url && (
              <a
                href={c.telegram_url}
                target="_blank"
                rel="noreferrer"
                className="w-full py-3 rounded-[12px] bg-[#DBEAFE] text-[#2563EB] font-medium text-[13px] block"
              >
                Telegram orqali bog‘lanish
              </a>
            )}
            <button
              type="button"
              onClick={() => setExpiredState(null)}
              className="w-full py-2.5 rounded-[12px] bg-slate-100 text-slate-700 text-[13px]"
            >
              Qayta kirish
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!auth) {
    return (
      <div className="h-[100dvh] w-screen bg-gradient-to-b from-white via-[#FFFBEB] to-[#F3F4F6] text-[#0F172A] flex flex-col items-center justify-center p-6 overflow-y-auto">
        <form
          onSubmit={handleLogin}
          className="max-w-sm w-full bg-white border border-slate-200 rounded-[24px] p-6 space-y-5 shadow-xl"
        >
          <div className="flex flex-col items-center text-center gap-2.5">
            <img src="/yagona-logo.png" alt="Taxi Haydovchi" className="h-20 w-20 object-contain drop-shadow-md" />
            <div>
              <div className="text-[20px] font-semibold text-[#0F172A]">Haydovchi kirish</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Faqat admin bergan login va parol bilan kiring</div>
            </div>
          </div>

          {loginErr && (
            <div className="p-3 rounded-[12px] bg-[#FEE2E2] border border-[#FCA5A5] text-[#B91C1C] text-[13px]">
              {loginErr}
            </div>
          )}

          <div className="space-y-3 text-[14px]">
            <input
              placeholder="Login"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="w-full px-3.5 py-3.5 rounded-[12px] bg-[#F8FAFC] border border-slate-200 focus:border-[#FFC107] focus:ring-2 focus:ring-[#FFC107]/25 text-[#0F172A] placeholder-slate-400 outline-none"
              required
            />
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                placeholder="Parol"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-3.5 pr-11 rounded-[12px] bg-[#F8FAFC] border border-slate-200 focus:border-[#FFC107] focus:ring-2 focus:ring-[#FFC107]/25 text-[#0F172A] placeholder-slate-400 outline-none"
                required
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
              >
                <MIcon name={showPass ? 'visibility_off' : 'visibility'} className="text-[20px]" />
              </button>
            </div>
          </div>

          <button
            disabled={busy}
            className="w-full py-3.5 rounded-[12px] bg-[#FFC107] hover:bg-[#F59E0B] text-[#0F172A] font-semibold text-[15px] shadow-sm transition"
          >
            {busy ? 'Kirilmoqda...' : 'Kirish'}
          </button>

          <div className="pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setShowServerCfg(!showServerCfg)}
              className="text-[12px] text-[#2878D0] underline"
            >
              {showServerCfg ? 'Server sozlamasini yopish' : 'Server manzilini sozlash'}
            </button>
            {showServerCfg && (
              <div className="mt-2 flex gap-2">
                <input
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://api.yagonataxi.uz"
                  className="flex-1 px-3 py-2 rounded-[10px] bg-[#F3F4F6] text-[12px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setApiBaseOverride(serverUrl);
                    setShowServerCfg(false);
                  }}
                  className="px-3 py-2 rounded-[10px] bg-[#171717] text-[#FFC107] text-[12px] font-medium"
                >
                  Saqlash
                </button>
              </div>
            )}
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <header className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2 shrink-0 shadow-xs z-20">
        <div className="min-w-0">
          <div className="font-semibold text-[15px] text-[#0F172A] truncate leading-tight">
            {auth.user?.first_name} {auth.user?.last_name}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1 whitespace-nowrap">
            <span>Kunlik:</span>
            <span className="font-semibold text-[#16A34A] tabular-nums">
              {formatSum(driverStats?.today_earnings || 0)}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleOnline}
          className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 shrink-0 transition shadow-xs ${
            isOnline
              ? 'bg-[#16A34A] text-white'
              : 'bg-slate-100 text-slate-600 border border-slate-200'
          }`}
        >
          {isOnline ? (
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-white" />
            </span>
          ) : (
            <MIcon name="offline" className="text-[14px] text-slate-500" />
          )}
          <span>{isOnline ? 'Onlayn' : 'Oflayn'}</span>
        </button>
      </header>

      <main className="flex-1 flex flex-col overflow-hidden relative">
        {error && (
          <div className="mx-3 mt-2 p-2.5 rounded-[12px] bg-[#FEE2E2] border border-[#FCA5A5] text-[#B91C1C] text-[12px] flex justify-between items-center gap-2 z-20">
            <span className="truncate">{error}</span>
            <button
              type="button"
              onClick={handleReconnect}
              className="px-2.5 py-1 rounded-[8px] bg-[#DC2626] text-white text-[11px] font-medium flex items-center gap-1 shrink-0"
            >
              <MIcon name="refresh" className="text-[13px]" />
              <span>Qayta urinish</span>
            </button>
          </div>
        )}

        {walletData && !walletData.can_accept_orders && (
          <div className="mx-3 mt-2 p-3 rounded-[12px] bg-[#FEE2E2] border border-[#FCA5A5] text-[#B91C1C] text-[12px] font-medium z-20">
            Hisobingizda mablag‘ yetarli emas. To‘ldirish uchun administratorga murojaat qiling.
          </div>
        )}

        {tab === 'home' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            {activeOrder && activeOrder.status === 'completed' ? (
              <div className="flex-1 overflow-y-auto p-4 flex items-center justify-center">
                <div className="w-full max-w-sm bg-white border border-slate-200 rounded-[20px] p-4 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[15px] text-[#0F172A] font-mono">
                      #{activeOrder.id.slice(-6)}
                    </span>
                    <span className="px-2.5 py-1 rounded-[8px] text-[11px] font-semibold bg-[#FEF3C7] text-[#92400E]">
                      Yakunlandi
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[13px] text-[#0F172A] bg-[#F8FAFC] border border-slate-200 rounded-[10px] px-3 py-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A] shrink-0" />
                    <span className="truncate font-medium">{shortAddr(activeOrder.pickup_address)}</span>
                    <span className="text-slate-400 shrink-0">→</span>
                    <span className="h-2.5 w-2.5 rounded-full bg-[#FFC107] shrink-0" />
                    <span className="truncate font-medium">{shortAddr(activeOrder.dropoff_address)}</span>
                  </div>
                  <div className="p-4 rounded-[14px] bg-[#ECFDF5] border border-[#A7F3D0] space-y-2">
                    <div className="flex items-center gap-2 text-[#15803D] font-semibold text-[14px]">
                      <MIcon name="check_circle" className="text-[18px]" />
                      <span>Safar yakunlandi</span>
                    </div>
                    <div className="flex justify-between items-baseline">
                      <span className="text-[13px] text-slate-600">Buyurtma summasi:</span>
                      <span className="text-[22px] font-semibold text-[#0F172A] tabular-nums">
                        {formatSum(
                          activeOrder.payment_amount ??
                            activeOrder.trip_final_price ??
                            activeOrder.estimated_price ??
                            0,
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-[12px] text-slate-600 pt-1.5 border-t border-[#A7F3D0]">
                      <span>Masofa: {Number(activeOrder.trip_distance_km || 0).toFixed(2)} km</span>
                      <span>Kunlik: {formatSum(driverStats?.today_earnings || 0)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveOrder(null);
                      setLiveMeter(null);
                    }}
                    className="w-full py-3.5 rounded-[12px] bg-[#FFC107] hover:bg-[#F59E0B] text-[#0F172A] font-semibold text-[15px]"
                  >
                    Yangi buyurtmalarga qaytish
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Full-width Crisp Light Street Map */}
                <div className="flex-1 relative min-h-[180px]">
                  <DriverMap
                    driverPos={driverPos}
                    targetType={
                      !activeOrder
                        ? 'idle'
                        : activeOrder.status === 'in_progress'
                          ? 'dropoff'
                          : 'pickup'
                    }
                    targetLabel={
                      !activeOrder
                        ? 'Siz'
                        : activeOrder.status === 'in_progress'
                          ? shortAddr(activeOrder.dropoff_address)
                          : shortAddr(activeOrder.pickup_address)
                    }
                    targetPos={
                      !activeOrder
                        ? null
                        : activeOrder.status === 'in_progress'
                          ? activeOrder.dropoff_lat && activeOrder.dropoff_lng
                            ? { lat: activeOrder.dropoff_lat, lng: activeOrder.dropoff_lng }
                            : null
                          : activeOrder.pickup_lat && activeOrder.pickup_lng
                            ? { lat: activeOrder.pickup_lat, lng: activeOrder.pickup_lng }
                            : null
                    }
                    routeGeometry={activeOrder ? routeGeometry : undefined}
                  />
                  {activeOrder?.status === 'in_progress' && (
                    <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[450] px-4 py-1.5 rounded-full bg-white border border-slate-200 shadow-md text-[13px] font-semibold text-[#0F172A] whitespace-nowrap tabular-nums">
                      Safarda •{' '}
                      {formatSum(
                        liveMeter?.currentPrice ??
                          activeOrder.trip_final_price ??
                          activeOrder.estimated_price ??
                          0,
                      )}{' '}
                      • {Number(liveMeter?.distanceKm ?? activeOrder.trip_distance_km ?? 0).toFixed(2)} km
                    </div>
                  )}
                </div>

                {/* Clean White Bottom Sheet (Image 1) */}
                <div className="bg-white rounded-t-[24px] border-t border-slate-200 shadow-[0_-6px_24px_rgba(15,23,42,0.08)] p-4 space-y-3 max-h-[54vh] overflow-y-auto shrink-0">
                  {activeOrder ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[16px] text-[#0F172A] font-mono">
                          #{activeOrder.id.slice(-6)}
                        </span>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                            activeOrder.status === 'in_progress'
                              ? 'bg-[#DCFCE7] text-[#15803D]'
                              : activeOrder.status === 'arrived' || activeOrder.status === 'waiting'
                                ? 'bg-[#DBEAFE] text-[#2563EB]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                          }`}
                        >
                          {STATUS_LABELS[activeOrder.status] || activeOrder.status}
                        </span>
                      </div>

                      <div className="bg-[#F8FAFC] border border-slate-200 rounded-[12px] px-3 py-2.5 space-y-1.5 text-[13px] text-[#0F172A]">
                        {activeOrder.status !== 'in_progress' && (
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A] shrink-0" />
                            <span className="truncate font-medium">{shortAddr(activeOrder.pickup_address)}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-[#FFC107] shrink-0" />
                          <span className="truncate font-medium">{shortAddr(activeOrder.dropoff_address)}</span>
                        </div>
                      </div>

                      {['arrived', 'waiting'].includes(activeOrder.status) && (
                        <div>
                          {waitCountdown > 0 ? (
                            <div className="px-3 py-2.5 rounded-[12px] bg-[#DCFCE7] text-[#15803D] text-[13px] font-semibold text-center tabular-nums">
                              Bepul kutish: {waitCountdown} soniya
                            </div>
                          ) : (
                            <div className="px-3 py-2.5 rounded-[12px] bg-[#FEE2E2] text-[#DC2626] text-[13px] font-semibold flex justify-between tabular-nums">
                              <span>Pullik kutish ({paidWaitInfo.seconds} s)</span>
                              <span>{formatSum(paidWaitInfo.charge)}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {activeOrder.status !== 'in_progress' && (
                        <div className="grid grid-cols-2 gap-2">
                          <a
                            href={activeOrder.customer_phone ? `tel:${activeOrder.customer_phone}` : undefined}
                            className="flex items-center justify-center gap-2 py-2.5 rounded-[12px] bg-[#DCFCE7] text-[#15803D] text-[13px] font-semibold"
                          >
                            <MIcon name="call" className="text-[16px]" />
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
                            <MIcon name="chat" className="text-[16px] text-[#F59E0B]" />
                            <span>Xabar</span>
                            {unreadChat > 0 && (
                              <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-[#DC2626] text-white text-[10px] flex items-center justify-center font-semibold">
                                {unreadChat}
                              </span>
                            )}
                          </button>
                        </div>
                      )}

                      {['accepted', 'arriving'].includes(activeOrder.status) && (
                        <button
                          type="button"
                          onClick={() => transition('arrived')}
                          className="w-full py-3.5 rounded-[12px] bg-[#2563EB] text-white font-semibold text-[15px] shadow-sm"
                        >
                          Yetib keldim
                        </button>
                      )}
                      {['arrived', 'waiting'].includes(activeOrder.status) && (
                        <button
                          type="button"
                          onClick={() => transition('in_progress')}
                          className="w-full py-3.5 rounded-[12px] bg-[#16A34A] text-white font-semibold text-[15px] shadow-sm"
                        >
                          Safarni boshlash →
                        </button>
                      )}
                      {activeOrder.status === 'in_progress' && (
                        <button
                          type="button"
                          onClick={() => transition('completed')}
                          className="w-full py-3.5 rounded-[12px] bg-[#FFC107] text-[#0F172A] font-semibold text-[15px] shadow-sm"
                        >
                          Safarni yakunlash
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="space-y-3">
                      <div className="text-[14px] font-semibold text-[#0F172A]">
                        Yangi buyurtmalar ({availableOrders.length})
                      </div>
                      {availableOrders.length === 0 ? (
                        <div className="bg-[#F8FAFC] border border-slate-200/70 rounded-[16px] py-8 px-4 text-center space-y-2.5">
                          <div className="h-14 w-14 rounded-full bg-[#FEF3C7] mx-auto flex items-center justify-center">
                            <MIcon name="online" className="text-[26px] text-[#F59E0B]" />
                          </div>
                          <div className="text-[13px] text-slate-500">Hozircha buyurtmalar yo‘q</div>
                        </div>
                      ) : (
                        availableOrders.map((o) => (
                          <div
                            key={o.id}
                            className="bg-[#F8FAFC] border border-slate-200 rounded-[16px] p-3.5 space-y-2.5 border-l-4 border-l-[#FFC107]"
                          >
                            <div className="font-semibold text-[14px] text-[#0F172A]">
                              {shortAddr(o.pickup_address)} → {shortAddr(o.dropoff_address)}
                            </div>
                            <div className="text-[12px] text-slate-600 font-medium tabular-nums">
                              {o.estimated_distance_km} km • {formatSum(o.estimated_price)}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => rejectOrder(o.id)}
                                className="py-2.5 rounded-[10px] bg-white border border-slate-200 text-slate-600 font-medium text-[13px]"
                              >
                                Rad etish
                              </button>
                              <button
                                type="button"
                                onClick={() => acceptOrder(o.id)}
                                className="py-2.5 rounded-[10px] bg-[#FFC107] text-[#0F172A] font-semibold text-[13px]"
                              >
                                Qabul qilish
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'wallet' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white border border-slate-200 rounded-[16px] p-4 space-y-1 shadow-xs">
                <div className="text-[12px] text-slate-500">Joriy balans</div>
                <div className="text-[20px] font-semibold text-[#0F172A] tabular-nums">
                  {formatSum(walletData?.wallet?.balance || 0)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 border-l-4 border-l-[#16A34A] rounded-[16px] p-4 space-y-1 shadow-xs">
                <div className="text-[12px] text-slate-500">Kunlik ({driverStats?.today_trips || 0} safar)</div>
                <div className="text-[20px] font-semibold text-[#16A34A] tabular-nums">
                  {formatSum(driverStats?.today_earnings || 0)}
                </div>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-[12px] p-3 text-[12px] text-slate-500">
              Balans faqat administrator tomonidan to‘ldiriladi.
            </div>
            {completedOrders.length > 0 && (
              <div className="space-y-2">
                <div className="text-[13px] font-semibold text-[#0F172A]">
                  Bajarilgan buyurtmalar ({completedOrders.length})
                </div>
                {completedOrders.map((ord: any) => (
                  <div
                    key={ord.id}
                    className="bg-white border border-slate-200 rounded-[12px] p-3.5 flex justify-between items-center gap-2 text-[13px] shadow-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#0F172A] truncate">
                        {shortAddr(ord.pickup_address)} → {shortAddr(ord.dropoff_address)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {Number(ord.trip_distance_km || ord.estimated_distance_km || 0).toFixed(1)} km •{' '}
                        {new Date(ord.trip_ended_at || ord.created_at).toLocaleString('uz-UZ')}
                      </div>
                    </div>
                    <span className="text-[#16A34A] font-semibold shrink-0 tabular-nums">
                      {formatSum(ord.payment_amount ?? ord.trip_final_price ?? ord.estimated_price ?? 0)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {(walletData?.transactions || []).length > 0 && (
              <div className="space-y-2">
                <div className="text-[13px] font-semibold text-[#0F172A]">
                  Hisob operatsiyalari
                </div>
                {(walletData?.transactions || []).map((tx: any) => (
                  <div
                    key={tx.id}
                    className="bg-white border border-slate-200 rounded-[12px] p-3.5 flex justify-between items-center text-[13px] shadow-xs"
                  >
                    <span className="text-[#0F172A] truncate pr-2">{tx.description}</span>
                    <span className={`font-medium shrink-0 tabular-nums ${tx.amount >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                      {formatSum(tx.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'profile' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="bg-white border border-slate-200 rounded-[18px] p-4 space-y-3.5 text-[14px] shadow-xs">
              <div className="font-semibold text-[16px] text-[#0F172A] flex items-center gap-2">
                <MIcon name="person" className="text-[18px] text-[#F59E0B]" />
                <span>Haydovchi profili</span>
              </div>
              <div className="text-slate-600 text-[13px]">Telefon: <span className="text-[#0F172A] font-medium">{auth.user?.phone}</span></div>
              {driverStats?.brand && (
                <div className="flex items-center justify-between gap-2 text-[13px] text-slate-600">
                  <span>Avtomobil: <span className="text-[#0F172A] font-medium">{driverStats.brand} {driverStats.model}</span></span>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[#0F172A] text-[#FFC107] font-mono text-[12px]">
                    {driverStats.plate_number}
                  </span>
                </div>
              )}
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="text-[13px] font-medium text-[#0F172A] flex items-center gap-1.5">
                  <MIcon name="sliders" className="text-[16px] text-[#F59E0B]" />
                  <span>Qabul qilinadigan tarif</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'all', label: 'Barchasi', img: null as string | null },
                    { id: 'tar_standard', label: 'Standart', img: '/tariffs/standart-car.png' },
                    { id: 'tar_comfort', label: 'Komfort', img: '/tariffs/komfort-car.png' },
                    { id: 'tar_business', label: 'Biznes', img: '/tariffs/biznes-car.png' },
                  ]
                    .filter((opt) => {
                      if (opt.id === 'all') return true;
                      const allowed: string[] = Array.isArray(driverStats?.allowed_tariffs)
                        ? driverStats.allowed_tariffs
                        : ['tar_standard', 'tar_comfort'];
                      return allowed.includes(opt.id);
                    })
                    .map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={async () => {
                          const next = opt.id as 'all' | 'tar_standard' | 'tar_comfort' | 'tar_business';
                          setPreferredTariff(next);
                          await apiFetch('/api/driver/tariff', {
                            method: 'PUT',
                            body: JSON.stringify({ preferredTariff: next }),
                          });
                          loadDriverState();
                        }}
                        className={`py-2.5 px-2 rounded-[12px] text-[12px] font-medium transition border flex flex-col items-center justify-center gap-1 ${
                          preferredTariff === opt.id
                            ? 'bg-[#FFFBEB] text-[#0F172A] border-[#FFC107] ring-1 ring-[#FFC107]'
                            : 'bg-[#F8FAFC] text-slate-600 border-slate-200'
                        }`}
                      >
                        {opt.img && (
                          <img src={opt.img} alt={opt.label} className="h-7 w-12 object-contain shrink-0" />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLogoutModalOpen(true)}
                className="w-full py-3 rounded-[12px] bg-[#FEE2E2] text-[#DC2626] font-semibold flex items-center justify-center gap-2"
              >
                <MIcon name="logout" className="text-[18px]" />
                <span>Chiqish</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Crisp Light Bottom Nav matching Image 1 */}
      <nav className="bg-white border-t border-slate-200 grid grid-cols-3 text-[12px] shrink-0">
        {[
          { id: 'home', label: 'Buyurtmalar', icon: 'local_taxi' },
          { id: 'wallet', label: 'Balans', icon: 'account_balance_wallet' },
          { id: 'profile', label: 'Profil', icon: 'person' },
        ].map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as any)}
              className={`py-2.5 flex flex-col items-center gap-1 transition font-medium ${
                active ? 'text-[#F59E0B] font-semibold' : 'text-slate-500'
              }`}
            >
              <MIcon name={item.icon} className="text-[20px]" />
              <span className="leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Logout Confirmation Modal */}
      {logoutModalOpen && (
        <div className="fixed inset-0 bg-black/45 z-[850] flex items-center justify-center p-6">
          <div className="max-w-xs w-full bg-white border border-slate-200 rounded-[22px] p-6 text-center space-y-4 shadow-2xl">
            <div className="h-12 w-12 rounded-full bg-[#FEE2E2] mx-auto flex items-center justify-center text-[#DC2626] text-[22px] font-semibold">
              !
            </div>
            <div className="space-y-1">
              <div className="text-[17px] font-semibold text-[#0F172A]">Tizimdan chiqish</div>
              <div className="text-[13px] text-slate-500">Smenani yakunlab chiqmoqchimisiz?</div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setLogoutModalOpen(false)}
                className="py-2.5 rounded-[12px] bg-slate-100 text-slate-700 font-medium text-[14px]"
              >
                Bekor qilish
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogoutModalOpen(false);
                  handleLogout();
                }}
                className="py-2.5 rounded-[12px] bg-[#DC2626] text-white font-semibold text-[14px]"
              >
                Chiqish
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Driver Order Chat Modal */}
      {chatOpen && activeOrder && (
        <div className="fixed inset-0 bg-black/45 z-[800] flex items-end justify-center">
          <div className="bg-white border-t border-slate-200 w-full max-w-md rounded-t-[24px] p-4 space-y-3 h-[68dvh] flex flex-col shadow-2xl text-[#0F172A]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="font-semibold text-[15px] text-[#0F172A] flex items-center gap-2">
                <MIcon name="chat" className="text-[18px] text-[#F59E0B]" />
                <span>Mijoz bilan chat</span>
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
              <div className="px-3 py-2 rounded-[10px] bg-[#FEE2E2] text-[#B91C1C] text-[12px]">
                {chatErr}
              </div>
            )}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {chatMessages.length === 0 ? (
                <div className="text-center text-[13px] text-slate-400 pt-10">
                  Hozircha xabarlar yo‘q
                </div>
              ) : (
                chatMessages.map((m) => {
                  const mine = m.sender_role === 'driver';
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[80%] px-3 py-2 rounded-[14px] text-[13px] ${
                          mine
                            ? 'bg-[#FFC107] text-[#0F172A]'
                            : 'bg-slate-100 text-[#0F172A]'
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
                className="flex-1 px-3.5 py-2.5 rounded-[12px] bg-slate-100 border border-slate-200 text-[14px] text-[#0F172A] placeholder-slate-400 outline-none"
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
    </div>
  );
}
