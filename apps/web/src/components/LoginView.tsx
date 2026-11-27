import { useState } from 'react';
import { motion } from 'framer-motion';
import { apiFetch, setToken } from '../lib/api';
import { Lang, T } from '../i18n/translations';
import { MIcon } from './MIcon';
import { YagonaLogo } from './YagonaLogo';

interface LoginViewProps {
  lang: Lang;
  setLang: (l: Lang) => void;
  onSuccess: (authData: any) => void;
}

const DEMO_ACCOUNTS = [
  {
    labelUz: 'Mijoz (Aziza)',
    labelRu: 'Клиент (Азиза)',
    phone: '+998901000002',
    badge: 'Customer',
    icon: 'person',
    iconBg: 'bg-emerald-100 text-emerald-700',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    cardBorder: 'hover:border-emerald-400',
  },
  {
    labelUz: 'Haydovchi + Mijoz (Jasur)',
    labelRu: 'Водитель + Клиент (Жасур)',
    phone: '+998901000003',
    badge: 'Driver + Customer',
    icon: 'directions_car',
    iconBg: 'bg-amber-100 text-amber-700',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    cardBorder: 'hover:border-amber-400',
  },
  {
    labelUz: 'Haydovchi 2 (Bobur)',
    labelRu: 'Водитель 2 (Бобур)',
    phone: '+998901000004',
    badge: 'Driver',
    icon: 'directions_car',
    iconBg: 'bg-blue-100 text-blue-700',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    cardBorder: 'hover:border-blue-400',
  },
  {
    labelUz: 'Administrator (Sardor)',
    labelRu: 'Администратор (Сардор)',
    phone: '+998901000001',
    badge: 'Admin',
    icon: 'admin_panel_settings',
    iconBg: 'bg-violet-100 text-violet-700',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
    cardBorder: 'hover:border-violet-400',
  },
];

export function LoginView({ lang, setLang, onSuccess }: LoginViewProps) {
  const t = T[lang];
  const [mode, setMode] = useState<'otp' | 'password'>('otp');
  const [phone, setPhone] = useState('+998901000002');
  const [password, setPassword] = useState('123456');
  const [showPassword, setShowPassword] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      setOtpSent(true);
      setDevCode(res.devCode);
      setOtpCode(res.devCode || '');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone, code: otpCode, firstName, lastName }),
      });
      setToken(res.token);
      onSuccess(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login-password', {
        method: 'POST',
        body: JSON.stringify({ phone, password }),
      });
      setToken(res.token);
      onSuccess(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function quickLogin(demoPhone: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login-password', {
        method: 'POST',
        body: JSON.stringify({ phone: demoPhone, password: '123456' }),
      });
      setToken(res.token);
      onSuccess(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between p-4 md:p-8 relative overflow-hidden">
      <div className="pointer-events-none absolute -top-36 -right-36 h-96 w-96 rounded-full bg-amber-300/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-36 -left-36 h-96 w-96 rounded-full bg-blue-300/20 blur-3xl" />

      <header className="max-w-5xl w-full mx-auto flex items-center justify-between z-10">
        <YagonaLogo size="md" subtitle={t.tagline} />
        <div className="flex items-center gap-1 bg-white border border-slate-200/80 rounded-lg p-1 shadow-xs">
          {(['uz', 'ru'] as Lang[]).map((l) => (
            <button
              key={l}
              onClick={() => setLang(l)}
              className={`px-3 py-1 rounded text-xs font-medium uppercase transition cursor-pointer ${
                lang === l
                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto my-8 grid md:grid-cols-2 gap-8 items-center z-10">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white border border-slate-200/80 rounded-lg p-6 md:p-7 shadow-md"
        >
          <h2 className="text-xl font-semibold text-slate-900">{t.loginTitle}</h2>
          <p className="text-xs text-slate-500 mt-1">{t.loginSubtitle}</p>

          <div className="grid grid-cols-2 gap-1.5 mt-5 p-1 bg-slate-100 rounded-lg border border-slate-200/70">
            <button
              type="button"
              onClick={() => {
                setMode('otp');
                setError(null);
              }}
              className={`py-2 rounded text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
                mode === 'otp'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <MIcon name="sms" className="text-[16px] text-blue-600" />
              {t.otpMode}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('password');
                setError(null);
              }}
              className={`py-2 rounded text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
                mode === 'password'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <MIcon name="key" className="text-[16px] text-amber-500" />
              {t.passwordMode}
            </button>
          </div>

          {error && (
            <div className="mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <MIcon name="error" className="text-[17px] shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'otp' ? (
            !otpSent ? (
              <form onSubmit={handleRequestOtp} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    {t.phoneLabel}
                  </label>
                  <div className="relative">
                    <MIcon
                      name="call"
                      className="text-[17px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                    />
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+998 90 123 45 67"
                      className="w-full pl-9 pr-4 py-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white outline-none text-sm text-slate-900 transition"
                      required
                    />
                  </div>
                </div>
                <button
                  disabled={loading}
                  className="w-full py-3 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-semibold text-sm shadow-xs flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  {loading && <MIcon name="progress_activity" className="text-[17px] animate-spin" />}
                  {t.sendOtp}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="mt-5 space-y-3">
                {devCode && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                    <MIcon name="check_circle" className="text-[17px] text-emerald-600 shrink-0" />
                    <span>
                      SMS OTP (Dev): <b className="font-mono text-sm">{devCode}</b>
                    </span>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {t.otpCode}
                  </label>
                  <input
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    maxLength={6}
                    className="w-full px-4 py-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white outline-none text-sm font-mono font-semibold tracking-widest text-slate-900"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder={t.firstName}
                    className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 outline-none focus:border-blue-500"
                  />
                  <input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder={t.lastName}
                    className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setError(null);
                    }}
                    className="px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <MIcon name="arrow_back" className="text-[16px]" />
                    {lang === 'uz' ? 'Orqaga' : 'Назад'}
                  </button>
                  <button
                    disabled={loading}
                    className="flex-1 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                  >
                    {loading && <MIcon name="progress_activity" className="text-[17px] animate-spin" />}
                    {t.verifyOtp}
                  </button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={handlePasswordLogin} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t.phoneLabel}
                </label>
                <div className="relative">
                  <MIcon
                    name="call"
                    className="text-[17px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  />
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white outline-none text-sm text-slate-900"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t.password}
                </label>
                <div className="relative">
                  <MIcon
                    name="lock"
                    className="text-[17px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-9 pr-10 py-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white outline-none text-sm text-slate-900"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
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
                className="w-full py-3 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-semibold text-sm shadow-xs flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
              >
                {loading && <MIcon name="progress_activity" className="text-[17px] animate-spin" />}
                {t.loginBtn}
              </button>
            </form>
          )}
        </motion.div>

        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-500">
            <MIcon name="auto_awesome" className="text-[16px] text-amber-500" />
            {t.demoAccounts}
          </div>
          <div className="grid gap-2.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.phone}
                onClick={() => quickLogin(acc.phone)}
                disabled={loading}
                className={`w-full text-left p-3.5 rounded-lg bg-white border border-slate-200/80 ${acc.cardBorder} shadow-xs hover:shadow-sm transition flex items-center justify-between cursor-pointer disabled:opacity-60`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`h-10 w-10 rounded-lg ${acc.iconBg} flex items-center justify-center`}
                  >
                    <MIcon name={acc.icon} className="text-[20px]" />
                  </div>
                  <div>
                    <div className="font-medium text-sm text-slate-900">
                      {lang === 'uz' ? acc.labelUz : acc.labelRu}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">{acc.phone}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded border ${acc.badgeClass}`}
                  >
                    {acc.badge}
                  </span>
                  <MIcon name="arrow_forward" className="text-[17px] text-slate-400" />
                </div>
              </button>
            ))}
          </div>
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-slate-500 z-10">
        Yagona Taxi © 2026 • Web • Android • iOS • Real-time NestJS + WebSocket
      </footer>
    </div>
  );
}
