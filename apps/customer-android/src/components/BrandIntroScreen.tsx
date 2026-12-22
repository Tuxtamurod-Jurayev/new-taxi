import { useEffect, useState } from 'react';

interface BrandIntroScreenProps {
  appName: string;
  appReady: boolean;
  onFinish: () => void;
}

export function BrandIntroScreen({ appName, appReady, onFinish }: BrandIntroScreenProps) {
  const [pct, setPct] = useState(12);

  useEffect(() => {
    const start = Date.now();
    const minMs = 2200;
    const interval = setInterval(() => {
      const elapsed = Date.now() - start;
      const target = Math.min(appReady ? 100 : 92, Math.round((elapsed / minMs) * 100));
      setPct((prev) => (target > prev ? target : prev));
      if (elapsed >= minMs && appReady) {
        setPct(100);
        clearInterval(interval);
        setTimeout(onFinish, 180);
      }
    }, 60);
    return () => clearInterval(interval);
  }, [appReady, onFinish]);

  return (
    <div
      className="fixed inset-0 z-[999] flex flex-col items-center justify-between text-white overflow-hidden select-none"
      style={{
        background: 'radial-gradient(circle at 50% 35%, #161c24 0%, #070a0f 70%)',
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 20px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 28px)',
      }}
    >
      <div className="w-full flex-1 flex flex-col items-center justify-center relative px-4">
        <div className="relative w-full max-w-[360px]">
          <img
            src="/splash-art.png"
            alt={appName}
            className="w-full h-auto object-contain mx-auto"
            style={{
              WebkitMaskImage:
                'linear-gradient(to bottom, transparent 0%, black 14%, black 82%, transparent 100%)',
              maskImage:
                'linear-gradient(to bottom, transparent 0%, black 14%, black 82%, transparent 100%)',
            }}
          />
        </div>
      </div>

      <div className="w-full max-w-[320px] px-5 space-y-4 text-center">
        <div className="text-[22px] font-semibold tracking-wider text-white drop-shadow-[0_0_14px_rgba(255,193,7,0.3)]">
          XUSH KELIBSIZ!
        </div>

        <div className="space-y-2">
          <div className="h-3 w-full rounded-full bg-[#151C26] border border-[#FFC107]/45 p-[2px] overflow-hidden shadow-[0_0_18px_rgba(255,193,7,0.2)]">
            <div
              className="h-full rounded-full transition-all duration-100"
              style={{
                width: `${pct}%`,
                background: 'linear-gradient(90deg, #D97706 0%, #FFC107 65%, #FEF08A 100%)',
                boxShadow: '0 0 14px rgba(255,193,7,0.8)',
              }}
            />
          </div>
          <div className="text-[13px] text-slate-300 font-medium tabular-nums">
            Yuklanmoqda... {pct}%
          </div>
        </div>

        <div className="pt-2 space-y-1.5">
          <div className="flex items-center justify-center gap-3 text-[#FFC107]/70">
            <span className="h-[1px] w-10 bg-gradient-to-r from-transparent to-[#FFC107]/60" />
            <svg width="24" height="18" viewBox="0 0 24 18" fill="none">
              <path d="M5 17L9 1M19 17L15 1" stroke="#FFC107" strokeWidth="2" strokeLinecap="round" />
              <path d="M12 1V4M12 8V11M12 14V17" stroke="#FFC107" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <span className="h-[1px] w-10 bg-gradient-to-l from-transparent to-[#FFC107]/60" />
          </div>
          <div className="text-[13px] text-slate-400">Yo‘lingiz bexatar bo‘lsin!</div>
        </div>
      </div>
    </div>
  );
}
