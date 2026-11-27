import { Suspense, lazy, useEffect, useState } from 'react';
import { Socket } from 'socket.io-client';
import { apiFetch, createSocket, getToken, setToken, UserRole } from './lib/api';
import { Lang, T } from './i18n/translations';
import { LoginView } from './components/LoginView';
import { MIcon } from './components/MIcon';
import { YagonaLogo } from './components/YagonaLogo';

const CustomerDashboard = lazy(() =>
  import('./components/CustomerDashboard').then((m) => ({ default: m.CustomerDashboard })),
);
const DriverDashboard = lazy(() =>
  import('./components/DriverDashboard').then((m) => ({ default: m.DriverDashboard })),
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
);

export function App() {
  const [lang, setLang] = useState<Lang>('uz');
  const [auth, setAuth] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [socket, setSocket] = useState<Socket | null>(null);
  const t = T[lang];

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    apiFetch('/api/auth/me')
      .then((res) => setAuth(res))
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!auth || !token) {
      socket?.disconnect();
      setSocket(null);
      return;
    }
    const s = createSocket(token);
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, [auth?.activeRole, auth?.user?.id]);

  async function handleSwitchRole(role: UserRole) {
    try {
      const res = await apiFetch('/api/auth/switch-role', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setToken(res.token);
      setAuth(res);
    } catch {
      // Ignore if role switch is not permitted
    }
  }

  function handleLogout() {
    setToken(null);
    socket?.disconnect();
    setSocket(null);
    setAuth(null);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-800 font-medium gap-2">
        <span className="h-3 w-3 rounded-full bg-amber-400 animate-ping" />
        Yagona Taxi yuklanmoqda...
      </div>
    );
  }

  if (!auth) {
    return <LoginView lang={lang} setLang={setLang} onSuccess={setAuth} />;
  }

  const activeRole: UserRole = auth.activeRole;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col">
      <header className="h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/70 px-4 flex items-center justify-between shrink-0 shadow-xs">
        <YagonaLogo
          size="sm"
          subtitle={`${auth.user.first_name} ${auth.user.last_name} • ${activeRole.toUpperCase()}`}
        />

        <div className="flex items-center gap-2">
          {auth.roles?.length > 1 && (
            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200/70 rounded-lg p-1">
              {auth.roles.map((r: UserRole) => (
                <button
                  key={r}
                  onClick={() => handleSwitchRole(r)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 capitalize transition cursor-pointer ${
                    activeRole === r
                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MIcon
                    name={
                      r === 'admin'
                        ? 'admin_panel_settings'
                        : r === 'driver'
                          ? 'directions_car'
                          : 'person'
                    }
                    className="text-[15px]"
                  />
                  {r}
                </button>
              ))}
            </div>
          )}

          <div className="hidden sm:flex items-center gap-1 bg-slate-50 border border-slate-200/70 rounded-lg p-1">
            {(['uz', 'ru'] as Lang[]).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                className={`px-2 py-1 rounded text-[11px] font-medium uppercase cursor-pointer transition ${
                  lang === l ? 'bg-amber-400 text-slate-900' : 'text-slate-500'
                }`}
              >
                {l}
              </button>
            ))}
          </div>

          <button
            onClick={handleLogout}
            className="p-2 rounded-lg bg-slate-50 border border-slate-200/70 hover:bg-rose-50 hover:text-rose-600 text-slate-600 transition cursor-pointer flex items-center justify-center"
            title={t.logout}
          >
            <MIcon name="logout" className="text-[18px]" />
          </button>
        </div>
      </header>

      <main className="flex-1">
        <Suspense
          fallback={
            <div className="h-[calc(100vh-64px)] flex items-center justify-center text-sm font-semibold text-slate-500">
              Yuklanmoqda...
            </div>
          }
        >
          {activeRole === 'customer' && (
            <CustomerDashboard
              lang={lang}
              profile={auth}
              socket={socket}
              onProfileUpdated={(res) => {
                setToken(res.token);
                setAuth(res);
              }}
            />
          )}
          {activeRole === 'driver' && (
            <DriverDashboard
              lang={lang}
              currentUserId={auth.user.id}
              socket={socket}
              onLogout={handleLogout}
            />
          )}
          {activeRole === 'admin' && <AdminDashboard socket={socket} />}
        </Suspense>
      </main>
    </div>
  );
}

export default App;
