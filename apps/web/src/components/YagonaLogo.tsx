interface YagonaLogoProps {
  size?: 'sm' | 'md';
  subtitle?: string;
}

export function YagonaLogo({ size = 'sm', subtitle }: YagonaLogoProps) {
  const boxSize = size === 'md' ? 'h-10 w-10 rounded-lg' : 'h-8 w-8 rounded-lg';
  const svgSize = size === 'md' ? 22 : 18;

  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`${boxSize} bg-gradient-to-br from-amber-300 via-amber-400 to-amber-500 flex items-center justify-center shadow-sm shadow-amber-400/30 border border-amber-300/80 shrink-0`}
      >
        <svg
          width={svgSize}
          height={svgSize}
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Stylized Pin + Taxi Roof Checker */}
          <path
            d="M12 2.5C7.86 2.5 4.5 5.86 4.5 10C4.5 15.25 12 21.5 12 21.5C12 21.5 19.5 15.25 19.5 10C19.5 5.86 16.14 2.5 12 2.5Z"
            fill="#0F172A"
          />
          <rect x="8.2" y="7.2" width="2.5" height="2.5" rx="0.5" fill="#FBBF24" />
          <rect x="13.3" y="7.2" width="2.5" height="2.5" rx="0.5" fill="#FBBF24" />
          <rect x="10.75" y="9.7" width="2.5" height="2.5" rx="0.5" fill="#FFFFFF" />
        </svg>
      </div>
      <div>
        <div className="flex items-center gap-1.5 leading-none">
          <span
            className={`${
              size === 'md' ? 'text-xl' : 'text-base'
            } font-semibold tracking-tight text-slate-900`}
          >
            Yagona
          </span>
          <span
            className={`${
              size === 'md' ? 'text-xs px-2 py-0.5' : 'text-[10px] px-1.5 py-0.5'
            } font-medium uppercase tracking-wider rounded-lg bg-amber-100 text-amber-800 border border-amber-200/80`}
          >
            Taxi
          </span>
        </div>
        {subtitle && (
          <div className="text-[11px] text-slate-500 mt-0.5 leading-tight">{subtitle}</div>
        )}
      </div>
    </div>
  );
}
