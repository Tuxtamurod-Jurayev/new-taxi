import { useState } from 'react';
import { apiFetch, setToken } from '../lib/api';
import { Lang } from '../i18n/translations';
import { MIcon } from './MIcon';
import { YagonaLogo } from './YagonaLogo';

interface LoginViewProps {
  lang: Lang;
  setLang: (l: Lang) => void;
  onSuccess: (authData: any) => void;
}

export function LoginView({ lang, setLang, onSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingAuth, setPendingAuth] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setToken(res.token);
      if (res.mustChangePassword) {
        setPendingAuth(res);
      } else {
        setPassword('');
        onSuccess(res);
      }
    } catch (err: any) {
      setError(err.message || 'Login yoki parol noto‘g‘ri');
    } finally {
      setLoading(false);
    }
  }

  async function handleChangeInitialPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError('Yangi parol kamida 6 ta belgidan iborat bo‘lishi kerak');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Yangi parol va tasdiqlash paroli mos kelmadi');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/api/auth/admin-change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: password, newPassword }),
      });
      const finalized = { ...pendingAuth, mustChangePassword: false };
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onSuccess(finalized);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-6">
      <header className="max-w-md w-full mx-auto flex items-center justify-between">
        <YagonaLogo size="md" subtitle="Administrator Boshqaruv Paneli" />
        <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-1">
          {(['uz', 'ru'] as Lang[]).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLang(l)}
              className={`px-2.5 py-1 rounded text-xs font-medium uppercase cursor-pointer ${
                lang === l ? 'bg-amber-400 text-slate-900' : 'text-slate-500'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-md w-full mx-auto my-auto bg-white border border-slate-200/80 rounded-xl p-6 shadow-xs space-y-4">
        {!pendingAuth ? (
          <>
            <div>
              <div className="text-lg font-medium text-slate-900">Admin paneliga kirish</div>
              <p className="text-xs text-slate-500 mt-0.5">
                Davom etish uchun administrator logini va parolini kiriting
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {error}
              </div>
            )}

            <form onSubmit={handleAdminLogin} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Administrator logini</label>
                <div className="relative">
                  <MIcon
                    name="admin_panel_settings"
                    className="text-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  />
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Loginni kiriting"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white outline-none text-sm text-slate-900"
                    autoComplete="username"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-600 mb-1">Parol</label>
                <div className="relative">
                  <MIcon
                    name="lock"
                    className="text-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Parolni kiriting"
                    className="w-full pl-9 pr-10 py-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white outline-none text-sm text-slate-900"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Parolni ko‘rsatish/yashirish"
                  >
                    <MIcon
                      name={showPassword ? 'visibility_off' : 'visibility'}
                      className="text-[18px]"
                    />
                  </button>
                </div>
              </div>

              <button
                disabled={loading}
                className="w-full py-3 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-medium text-sm cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Tekshirilmoqda...' : 'Tizimga kirish'}
              </button>
            </form>
          </>
        ) : (
          <form onSubmit={handleChangeInitialPassword} className="space-y-3 text-xs">
            <div>
              <div className="text-lg font-medium text-slate-900">
                Yangi parol o‘rnatish (1-kirish)
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Xavfsizlik uchun boshlang‘ich parolni yangi parolga almashtiring
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">
                {error}
              </div>
            )}

            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Yangi parol (kamida 6 belgi)"
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-sm"
              required
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Yangi parolni tasdiqlang"
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-sm"
              required
            />
            <button
              disabled={loading}
              className="w-full py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Saqlanmoqda...' : 'Parolni yangilash va kirish'}
            </button>
          </form>
        )}
      </main>

      <footer className="max-w-md w-full mx-auto text-center text-xs text-slate-500">
        Yagona Taxi © 2026 • Administrator Paneli
      </footer>
    </div>
  );
}
