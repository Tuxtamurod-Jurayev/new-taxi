import { useEffect, useState } from 'react';

interface BrandIntroScreenProps {
  appName: string;
  appReady: boolean;
  onFinish: () => void;
}

/**
 * Modular BrandIntroScreen prepared for future custom intro animation assets
 * placed in /assets/branding/intro/ (intro.mp4, intro.webm, or intro.gif).
 * Falls back cleanly to static Yagona Taxi logo when no animation asset exists.
 */
export function BrandIntroScreen({ appName, appReady, onFinish }: BrandIntroScreenProps) {
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [introDone, setIntroDone] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/assets/branding/intro/intro.mp4', { method: 'HEAD' })
      .then((res) => {
        if (active && res.ok) setVideoSrc('/assets/branding/intro/intro.mp4');
      })
      .catch(() => {});

    const timer = setTimeout(() => {
      if (active) setIntroDone(true);
    }, 2000);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (introDone && appReady) {
      onFinish();
    }
  }, [introDone, appReady, onFinish]);

  return (
    <div
      className="fixed inset-0 z-[999] bg-[#0B0B0B] flex flex-col items-center justify-center p-6"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {videoSrc ? (
        <video
          src={videoSrc}
          autoPlay
          muted
          playsInline
          onEnded={() => setIntroDone(true)}
          onError={() => setVideoSrc(null)}
          className="w-56 h-56 object-contain rounded-[24px]"
        />
      ) : (
        <div className="animate-yagona-zoom flex flex-col items-center gap-4">
          <img
            src="/yagona-logo.png"
            alt={appName}
            className="w-36 h-36 rounded-[24px] object-contain shadow-lg"
          />
          <div className="text-[22px] font-semibold text-[#FFC107] tracking-tight">{appName}</div>
        </div>
      )}
      <div className="mt-6 flex items-center gap-2 text-[13px] text-white/75">
        <span className="h-4 w-4 rounded-full border-2 border-[#FFC107] border-t-transparent animate-spin" />
        <span>Yuklanmoqda...</span>
      </div>
    </div>
  );
}
