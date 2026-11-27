interface MIconProps {
  name: string;
  className?: string;
  filled?: boolean;
}

export function MIcon({ name, className = 'text-[18px]', filled = false }: MIconProps) {
  return (
    <span
      className={`material-symbols-rounded ${className}`}
      style={{
        fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24`,
      }}
      aria-hidden="true"
    >
      {name}
    </span>
  );
}
