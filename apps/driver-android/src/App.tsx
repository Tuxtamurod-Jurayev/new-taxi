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

  // Restore session via refreshToken on startup (never stores plaintext password)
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
      <div className="h-screen w-screen bg-slate-900 text-amber-300 flex flex-col items-center justify-center gap-3">
        <MIcon name="directions_car" className="text-[48px]" />
        <div className="text-lg font-medium">TAXI HAYDOVCHI</div>
        <div className="text-xs text-slate-300">Sessiya tekshirilmoqda...</div>
      </div>
    );
  }

  if (expiredState) {
    const c = expiredState.adminContact || {};
    return (
      <div className="h-screen w-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-xl p-6 space-y-4 text-center shadow-sm">
          <MIcon name="lock_clock" className="text-[44px] text-rose-600 mx-auto" />
          <div className="text-base font-medium text-slate-900">Kirish muddati yakunlangan</div>
          <p className="text-xs text-slate-600 leading-relaxed">{expiredState.message}</p>
          <div className="space-y-2 pt-2">
            <a
              href={`tel:${c.support_phone || '+998901000001'}`}
              className="w-full py-3 rounded-lg bg-amber-400 text-slate-900 font-medium text-xs flex items-center justify-center gap-2"
            >
              <MIcon name="call" className="text-[17px]" />
              ADMIN BILAN BOG‘LANISH ({c.support_phone || '+998901000001'})
            </a>
            {c.telegram_url && (
              <a
                href={c.telegram_url}
                target="_blank"
                rel="noreferrer"
                className="w-full py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 font-medium text-xs block"
              >
                Telegram orqali bog‘lanish
              </a>
            )}
            <button
              type="button"
              onClick={() => setExpiredState(null)}
              className="w-full py-2 rounded-lg bg-slate-100 text-slate-700 text-xs"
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
      <div className="h-screen w-screen bg-slate-50 flex items-center justify-center p-6">
        <form
          onSubmit={handleLogin}
          className="max-w-sm w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-lg bg-slate-900 text-amber-300 flex items-center justify-center">
              <MIcon name="directions_car" className="text-[24px]" />
            </div>
            <div>
              <div className="text-base font-medium text-slate-900">Taxi Haydovchi</div>
              <div className="text-xs text-slate-500">Admin bergan login-parol bilan kiring</div>
            </div>
          </div>

          {loginErr && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {loginErr}
            </div>
          )}

          <div className="space-y-2.5 text-xs">
            <input
              placeholder="Login (yoki telefon)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200"
              required
            />
            <input
              type="password"
              placeholder="Parol"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200"
              required
            />
          </div>

          <button
            disabled={busy}
            className="w-full py-3 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-medium text-sm"
          >
            {busy ? 'Kirilmoqda...' : 'Kirish'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 text-xs">
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div>
          <div className="font-medium text-sm text-slate-900">
            {auth.user?.first_name} {auth.user?.last_name}
          </div>
          <div className="text-[11px] text-slate-500">
            Balans: {formatSum(walletData?.wallet?.balance || 0)}
          </div>
        </div>
        <button
          type="button"
          onClick={toggleOnline}
          className={`px-3 py-1.5 rounded-lg font-medium ${
            isOnline ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-700'
          }`}
        >
          {isOnline ? 'Onlayn' : 'Oflayn'}
        </button>
      </header>

      <main className="flex-1 overflow-y-auto p-4 space-y-3">
        {error && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">
            {error}
          </div>
        )}

        {walletData && !walletData.can_accept_orders && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium">
            Hisobingizda mablag‘ yetarli emas. Hisobingizni to‘ldirish uchun taxi park
            administratoriga murojaat qiling.
          </div>
        )}

        {tab === 'home' && (
          <>
            {activeOrder ? (
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="font-medium text-sm text-slate-900">
                  Faol buyurtma #{activeOrder.id} ({activeOrder.status})
                </div>
                <div className="text-slate-600">
                  {activeOrder.pickup_address} → {activeOrder.dropoff_address}
                </div>

                {['arrived', 'waiting'].includes(activeOrder.status) && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                    {waitCountdown > 0 ? (
                      <span className="text-emerald-700 font-medium">
                        Bepul kutish: {waitCountdown} soniya
                      </span>
                    ) : (
                      <div className="flex justify-between text-rose-700 font-medium">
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
                    className="w-full py-3 rounded-lg bg-blue-600 text-white font-medium"
                  >
                    Yetib keldim
                  </button>
                )}
                {['arrived', 'waiting'].includes(activeOrder.status) && (
                  <button
                    type="button"
                    onClick={() => transition('in_progress')}
                    className="w-full py-3 rounded-lg bg-emerald-600 text-white font-medium"
                  >
                    Safarni boshlash
                  </button>
                )}
                {activeOrder.status === 'in_progress' && (
                  <button
                    type="button"
                    onClick={() => transition('completed')}
                    className="w-full py-3 rounded-lg bg-rose-600 text-white font-medium"
                  >
                    Safarni yakunlash
                  </button>
                )}
                {activeOrder.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => setActiveOrder(null)}
                    className="w-full py-2.5 rounded-lg bg-amber-400 text-slate-900 font-medium"
                  >
                    Yangi buyurtmalarga qaytish
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="font-medium text-slate-600">
                  Yangi buyurtmalar ({availableOrders.length})
                </div>
                {availableOrders.map((o) => (
                  <div
                    key={o.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5"
                  >
                    <div className="font-medium text-slate-900">
                      {o.pickup_address} → {o.dropoff_address}
                    </div>
                    <div className="text-slate-500">
                      {o.estimated_distance_km} km • {formatSum(o.estimated_price)}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => rejectOrder(o.id)}
                        className="py-2.5 rounded-lg bg-slate-100 text-slate-700 font-medium"
                      >
                        Rad etish
                      </button>
                      <button
                        type="button"
                        onClick={() => acceptOrder(o.id)}
                        className="py-2.5 rounded-lg bg-amber-400 text-slate-900 font-medium"
                      >
                        Qabul qilish
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'wallet' && walletData && (
          <div className="space-y-2.5">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-slate-500">Joriy balans</div>
              <div className="text-lg font-medium text-slate-900">
                {formatSum(walletData.wallet?.balance || 0)}
              </div>
              <div className="text-[11px] text-slate-500">
                Balans faqat administrator tomonidan to‘ldiriladi.
              </div>
            </div>
            {(walletData.transactions || []).map((tx: any) => (
              <div
                key={tx.id}
                className="bg-white border border-slate-200 rounded-lg p-3 flex justify-between"
              >
                <span>{tx.description}</span>
                <span className={tx.amount >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                  {formatSum(tx.amount)}
                </span>
              </div>
            ))}
          </div>
        )}

        {tab === 'profile' && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="font-medium text-sm text-slate-900">Haydovchi profili</div>
            <div className="text-slate-600">Telefon: {auth.user?.phone}</div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium"
            >
              Chiqish
            </button>
          </div>
        )}
      </main>

      <nav className="bg-white border-t border-slate-200 grid grid-cols-3 text-[11px]">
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
              tab === item.id ? 'text-blue-600 font-medium' : 'text-slate-500'
            }`}
          >
            <MIcon name={item.icon} className="text-[20px]" />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
