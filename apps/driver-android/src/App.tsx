import { useEffect, useState } from 'react';
import { Socket } from 'socket.io-client';
import {
  apiFetch,
  createSocket,
  formatSum,
  getOrCreateDeviceId,
  getRefreshToken,
  setSessionTokens,
} from './lib/api';

function MIcon({ name, className = '' }: { name: string; className?: string }) {
  return <span className={`material-symbols-rounded ${className}`}>{name}</span>;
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
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [socket, setSocket] = useState<Socket | null>(null);
  const [tab, setTab] = useState<'home' | 'wallet' | 'profile'>('home');
  const [isOnline, setIsOnline] = useState(false);
  const [walletData, setWalletData] = useState<any | null>(null);
  const [availableOrders, setAvailableOrders] = useState<any[]>([]);
  const [activeOrder, setActiveOrder] = useState<any | null>(null);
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
      const [wal, avail, myOrds] = await Promise.all([
        apiFetch('/api/finance/wallet'),
        apiFetch('/api/orders/available'),
        apiFetch('/api/orders/my'),
      ]);
      setWalletData(wal);
      setAvailableOrders(avail);
      const cur = myOrds.find((o: any) => !['completed', 'cancelled'].includes(o.status));
      if (cur) setActiveOrder(cur);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    if (!socket) return;
    const onNewOrder = (ord: any) => {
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

    socket.on('order:new', onNewOrder);
    socket.on('order:offer_expired', onExpired);
    socket.on('order:closed', onClosed);
    socket.on('order:updated', onUpdated);
    return () => {
      socket.off('order:new', onNewOrder);
      socket.off('order:offer_expired', onExpired);
      socket.off('order:closed', onClosed);
      socket.off('order:updated', onUpdated);
    };
  }, [socket]);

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
      <div className="h-screen w-screen bg-[#171717] text-[#FFC107] flex flex-col items-center justify-center gap-3">
        <MIcon name="directions_car" className="text-[48px]" />
        <div className="text-[20px] font-semibold">TAXI HAYDOVCHI</div>
        <div className="text-[13px] text-white/70">Sessiya tekshirilmoqda...</div>
      </div>
    );
  }

  if (expiredState) {
    const c = expiredState.adminContact || {};
    return (
      <div className="h-screen w-screen bg-[#F3F4F6] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-[20px] p-6 space-y-4 text-center shadow-sm">
          <MIcon name="lock_clock" className="text-[44px] text-[#DC3545] mx-auto" />
          <div className="text-[18px] font-semibold text-[#171717]">Kirish muddati yakunlangan</div>
          <p className="text-[13px] text-[#444444] leading-relaxed">{expiredState.message}</p>
          <div className="space-y-2.5 pt-2">
            <a
              href={`tel:${c.support_phone || '+998901000001'}`}
              className="w-full py-3.5 rounded-[12px] bg-[#FFC107] text-[#171717] font-semibold text-[14px] flex items-center justify-center gap-2"
            >
              <MIcon name="call" className="text-[18px]" />
              ADMIN BILAN BOG‘LANISH
            </a>
            {c.telegram_url && (
              <a
                href={c.telegram_url}
                target="_blank"
                rel="noreferrer"
                className="w-full py-3 rounded-[12px] bg-[#2878D0]/10 text-[#2878D0] font-medium text-[13px] block"
              >
                Telegram orqali bog‘lanish
              </a>
            )}
            <button
              type="button"
              onClick={() => setExpiredState(null)}
              className="w-full py-2.5 rounded-[12px] bg-[#F3F4F6] text-[#444444] text-[13px]"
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
      <div className="h-screen w-screen bg-[#F3F4F6] flex items-center justify-center p-6">
        <form
          onSubmit={handleLogin}
          className="max-w-sm w-full bg-white rounded-[20px] p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-[12px] bg-[#171717] text-[#FFC107] flex items-center justify-center">
              <MIcon name="directions_car" className="text-[26px]" />
            </div>
            <div>
              <div className="text-[18px] font-semibold text-[#171717]">Taxi Haydovchi</div>
              <div className="text-[12px] text-[#444444]">Admin bergan login-parol bilan kiring</div>
            </div>
          </div>

          {loginErr && (
            <div className="p-3 rounded-[12px] bg-[#DC3545]/10 text-[#DC3545] text-[13px]">
              {loginErr}
            </div>
          )}

          <div className="space-y-3 text-[14px]">
            <input
              placeholder="Login (yoki telefon)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-3 rounded-[12px] bg-[#F3F4F6] outline-none"
              required
            />
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                placeholder="Parol"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-3 pr-11 rounded-[12px] bg-[#F3F4F6] outline-none"
                required
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#444444]"
              >
                <MIcon name={showPass ? 'visibility_off' : 'visibility'} className="text-[20px]" />
              </button>
            </div>
          </div>

          <button
            disabled={busy}
            className="w-full py-3.5 rounded-[12px] bg-[#FFC107] text-[#171717] font-semibold text-[15px]"
          >
            {busy ? 'Kirilmoqda...' : 'Kirish'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#F3F4F6] text-[#171717]">
      <header className="bg-white border-b border-black/5 px-4 py-3 flex items-center justify-between">
        <div>
          <div className="font-semibold text-[16px] text-[#171717]">
            {auth.user?.first_name} {auth.user?.last_name}
          </div>
          <div className="text-[12px] text-[#444444]">
            Balans: {formatSum(walletData?.wallet?.balance || 0)}
          </div>
        </div>
        <button
          type="button"
          onClick={toggleOnline}
          className={`px-4 py-2 rounded-[12px] text-[13px] font-semibold ${
            isOnline ? 'bg-[#16A36A] text-white' : 'bg-[#F3F4F6] text-[#444444]'
          }`}
        >
          {isOnline ? 'Onlayn' : 'Oflayn'}
        </button>
      </header>

      <main className="flex-1 overflow-y-auto p-4 space-y-3">
        {error && (
          <div className="p-3 rounded-[12px] bg-[#DC3545]/10 text-[#DC3545] text-[13px] flex justify-between items-center">
            <span>{error}</span>
            <button type="button" onClick={loadDriverState} className="font-semibold underline">
              Qayta urinish
            </button>
          </div>
        )}

        {walletData && !walletData.can_accept_orders && (
          <div className="p-3.5 rounded-[16px] bg-[#DC3545]/10 text-[#DC3545] text-[13px] font-medium">
            Hisobingizda mablag‘ yetarli emas. Hisobingizni to‘ldirish uchun taxi park
            administratoriga murojaat qiling.
          </div>
        )}

        {tab === 'home' && (
          <>
            {activeOrder ? (
              <div className="bg-white rounded-[16px] p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[16px] text-[#171717]">
                    Buyurtma #{activeOrder.id.slice(-6)}
                  </span>
                  <span className="px-2.5 py-1 rounded-[8px] bg-[#FFC107]/20 text-[#171717] text-[12px] font-medium">
                    {activeOrder.status}
                  </span>
                </div>
                <div className="text-[14px] text-[#444444]">
                  {activeOrder.pickup_address} → {activeOrder.dropoff_address}
                </div>

                {['arrived', 'waiting'].includes(activeOrder.status) && (
                  <div className="p-3 rounded-[12px] bg-[#F3F4F6]">
                    {waitCountdown > 0 ? (
                      <span className="text-[#16A36A] text-[14px] font-semibold">
                        Bepul kutish: {waitCountdown} soniya
                      </span>
                    ) : (
                      <div className="flex justify-between text-[#DC3545] text-[14px] font-semibold">
                        <span>Pullik kutish ({paidWaitInfo.seconds} s)</span>
                        <span>{formatSum(paidWaitInfo.charge)}</span>
                      </div>
                    )}
                  </div>
                )}

                {['accepted', 'arriving'].includes(activeOrder.status) && (
                  <button
                    type="button"
                    onClick={() => transition('arrived')}
                    className="w-full py-3.5 rounded-[12px] bg-[#2878D0] text-white font-semibold text-[15px]"
                  >
                    Yetib keldim
                  </button>
                )}
                {['arrived', 'waiting'].includes(activeOrder.status) && (
                  <button
                    type="button"
                    onClick={() => transition('in_progress')}
                    className="w-full py-3.5 rounded-[12px] bg-[#16A36A] text-white font-semibold text-[15px]"
                  >
                    Safarni boshlash
                  </button>
                )}
                {activeOrder.status === 'in_progress' && (
                  <button
                    type="button"
                    onClick={() => transition('completed')}
                    className="w-full py-3.5 rounded-[12px] bg-[#DC3545] text-white font-semibold text-[15px]"
                  >
                    Safarni yakunlash
                  </button>
                )}
                {activeOrder.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => setActiveOrder(null)}
                    className="w-full py-3.5 rounded-[12px] bg-[#FFC107] text-[#171717] font-semibold text-[15px]"
                  >
                    Yangi buyurtmalarga qaytish
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-[14px] font-medium text-[#444444]">
                  Yangi buyurtmalar ({availableOrders.length})
                </div>
                {availableOrders.length === 0 ? (
                  <div className="bg-white rounded-[16px] p-8 text-center space-y-2">
                    <MIcon name="local_taxi" className="text-[36px] text-[#444444]/40 mx-auto" />
                    <div className="text-[14px] text-[#444444]">Hozircha buyurtmalar yo‘q</div>
                  </div>
                ) : (
                  availableOrders.map((o) => (
                    <div
                      key={o.id}
                      className="bg-white rounded-[16px] p-4 space-y-3 shadow-xs border-l-4 border-[#FFC107]"
                    >
                      <div className="font-semibold text-[15px] text-[#171717]">
                        {o.pickup_address} → {o.dropoff_address}
                      </div>
                      <div className="text-[13px] text-[#444444]">
                        {o.estimated_distance_km} km • {formatSum(o.estimated_price)}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => rejectOrder(o.id)}
                          className="py-3 rounded-[12px] bg-[#F3F4F6] text-[#444444] font-medium text-[14px]"
                        >
                          Rad etish
                        </button>
                        <button
                          type="button"
                          onClick={() => acceptOrder(o.id)}
                          className="py-3 rounded-[12px] bg-[#FFC107] text-[#171717] font-semibold text-[14px]"
                        >
                          Qabul qilish
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )}

        {tab === 'wallet' && walletData && (
          <div className="space-y-3">
            <div className="bg-white rounded-[16px] p-4 space-y-1.5 shadow-xs">
              <div className="text-[12px] text-[#444444]">Joriy balans</div>
              <div className="text-[24px] font-semibold text-[#171717]">
                {formatSum(walletData.wallet?.balance || 0)}
              </div>
              <div className="text-[12px] text-[#444444]">
                Balans faqat administrator tomonidan to‘ldiriladi.
              </div>
            </div>
            {(walletData.transactions || []).map((tx: any) => (
              <div
                key={tx.id}
                className="bg-white rounded-[12px] p-3.5 flex justify-between items-center text-[13px]"
              >
                <span className="text-[#171717]">{tx.description}</span>
                <span className={tx.amount >= 0 ? 'text-[#16A36A] font-medium' : 'text-[#DC3545] font-medium'}>
                  {formatSum(tx.amount)}
                </span>
              </div>
            ))}
          </div>
        )}

        {tab === 'profile' && (
          <div className="bg-white rounded-[16px] p-4 space-y-3 shadow-xs text-[14px]">
            <div className="font-semibold text-[16px] text-[#171717]">Haydovchi profili</div>
            <div className="text-[#444444]">Telefon: {auth.user?.phone}</div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full py-3 rounded-[12px] bg-[#DC3545]/10 text-[#DC3545] font-semibold"
            >
              Chiqish
            </button>
          </div>
        )}
      </main>

      <nav className="bg-white border-t border-black/5 grid grid-cols-3 text-[12px]">
        {[
          { id: 'home', label: 'Buyurtmalar', icon: 'local_taxi' },
          { id: 'wallet', label: 'Balans', icon: 'account_balance_wallet' },
          { id: 'profile', label: 'Profil', icon: 'person' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as any)}
            className={`py-2.5 flex flex-col items-center gap-0.5 ${
              tab === item.id ? 'text-[#171717] font-semibold' : 'text-[#444444]'
            }`}
          >
            <MIcon name={item.icon} className="text-[22px]" />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
