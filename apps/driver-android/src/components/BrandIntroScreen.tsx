import { useEffect, useState } from 'react';

interface BrandIntroScreenProps {
  appName: string;
  appReady: boolean;
  onFinish: () => void;
}

export function BrandIntroScreen({ appName, appReady, onFinish }: BrandIntroScreenProps) {
  const [pct, setPct] = useState(14);

  useEffect(() => {
    const start = Date.now();
    const minMs = 2000;
    const interval = setInterval(() => {
      const elapsed = Date.now() - start;
      const target = Math.min(appReady ? 100 : 92, Math.round((elapsed / minMs) * 100));
      setPct((prev) => (target > prev ? target : prev));
      if (elapsed >= minMs && appReady) {
        setPct(100);
        clearInterval(interval);
        setTimeout(onFinish, 160);
      }
    }, 55);
    return () => clearInterval(interval);
  }, [appReady, onFinish]);

  return (
    <div
      className="fixed inset-0 z-[999] flex flex-col items-center justify-between overflow-hidden select-none"
      style={{
        background: 'linear-gradient(180deg, #FFFFFF 0%, #FFFBEB 60%, #FEF3C7 100%)',
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 28px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 32px)',
      }}
    >
      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-5">
        <div className="relative">
          <div className="absolute inset-0 rounded-[36px] bg-[#FFC107]/30 blur-2xl scale-110" />
          <img
            src="/yagona-logo.png"
            alt={appName}
            className="relative h-44 w-44 object-contain drop-shadow-[0_14px_28px_rgba(15,23,42,0.16)]"
          />
        </div>
        <div className="space-y-1">
          <div className="text-[28px] font-semibold tracking-tight text-[#0F172A]">
            YAGONA <span className="text-[#F59E0B]">TAXI</span>
          </div>
          <div className="text-[13px] font-medium text-slate-600 uppercase tracking-widest">
            {appName}
          </div>
        </div>
      </div>

      <div className="w-full max-w-[300px] px-5 space-y-3.5 text-center">
        <div className="text-[19px] font-semibold tracking-wide text-[#0F172A]">
          XUSH KELIBSIZ!
        </div>

        <div className="space-y-1.5">
          <div className="h-2.5 w-full rounded-full bg-white border border-amber-300/80 p-[2px] overflow-hidden shadow-inner">
            <div
              className="h-full rounded-full transition-all duration-100"
              style={{
                width: `${pct}%`,
                background: 'linear-gradient(90deg, #F59E0B 0%, #FFC107 70%, #FDE047 100%)',
              }}
            />
          </div>
          <div className="text-[12px] text-slate-600 font-medium tabular-nums">
            Yuklanmoqda... {pct}%
          </div>
        </div>

        <div className="text-[13px] text-slate-500 font-medium pt-1">
          Yo‘lingiz bexatar bo‘lsin!
        </div>
      </div>
    </div>
  );
}
