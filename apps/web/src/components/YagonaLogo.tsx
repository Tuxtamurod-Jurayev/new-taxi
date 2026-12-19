interface YagonaLogoProps {
  size?: 'sm' | 'md';
  subtitle?: string;
}

export function YagonaLogo({ size = 'sm', subtitle }: YagonaLogoProps) {
  const boxSize = size === 'md' ? 'h-11 w-11 rounded-[12px]' : 'h-9 w-9 rounded-[10px]';

  return (
    <div className="flex items-center gap-2.5 select-none">
      <img
        src="/yagona-logo.png"
        alt="Yagona Taxi"
        className={`${boxSize} object-cover shrink-0 bg-[#171717] border border-[#FFC107]/40 shadow-xs`}
      />
      <div>
        <div className="flex items-center gap-1.5 leading-none">
          <span
            className={`${
              size === 'md' ? 'text-xl' : 'text-base'
            } font-semibold tracking-tight text-[#171717]`}
          >
            Yagona
          </span>
          <span
            className={`${
              size === 'md' ? 'text-xs px-2 py-0.5' : 'text-[10px] px-1.5 py-0.5'
            } font-medium uppercase tracking-wider rounded-[8px] bg-[#FFC107] text-[#171717]`}
          >
            Taxi
          </span>
        </div>
        {subtitle && (
          <div className="text-[11px] text-[#444444] mt-0.5 leading-none">{subtitle}</div>
        )}
      </div>
    </div>
  );
}
