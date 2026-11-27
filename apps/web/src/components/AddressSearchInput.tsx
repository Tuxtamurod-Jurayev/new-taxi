import { useEffect, useState } from 'react';
import { TASHKENT_PLACES } from '../lib/api';
import { MIcon } from './MIcon';

export interface PlaceValue {
  address: string;
  lat: number;
  lng: number;
}

interface AddressSearchInputProps {
  value: string;
  placeholder: string;
  lang: 'uz' | 'ru';
  dotColor: string;
  onSelect: (place: PlaceValue) => void;
  rightActions?: React.ReactNode;
}

export function AddressSearchInput({
  value,
  placeholder,
  lang,
  dotColor,
  onSelect,
  rightActions,
}: AddressSearchInputProps) {
  const [query, setQuery] = useState(value);
  const [results, setResults] = useState<Array<{ name: string; lat: number; lng: number }>>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setResults([]);
      return;
    }

    const localMatches = TASHKENT_PLACES.filter((p) =>
      p.name.toLowerCase().includes(q.toLowerCase()),
    );
    setResults(localMatches);

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&countrycodes=uz&limit=5&q=${encodeURIComponent(q)}`,
          { headers: { 'Accept-Language': lang } },
        );
        if (!res.ok) return;
        const data = (await res.json()) as Array<{
          display_name: string;
          lat: string;
          lon: string;
        }>;
        const remote = data.map((item) => ({
          name: item.display_name.split(',').slice(0, 2).join(', '),
          lat: Number(Number(item.lat).toFixed(5)),
          lng: Number(Number(item.lon).toFixed(5)),
        }));
        const merged = [...localMatches];
        for (const r of remote) {
          if (!merged.some((m) => m.name === r.name)) merged.push(r);
        }
        setResults(merged.slice(0, 6));
      } catch {
        // Keep local matches if offline
      }
    }, 320);

    return () => clearTimeout(timer);
  }, [query, open, lang]);

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${dotColor} shrink-0`} />
        <div className="flex-1 relative">
          <MIcon
            name="search"
            className="text-[16px] text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            value={query}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 180)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder={placeholder}
            className="w-full bg-slate-50/90 border border-slate-200/80 focus:border-blue-400 focus:bg-white rounded-lg pl-8 pr-8 py-2 text-xs font-normal text-slate-800 outline-none transition"
          />
          {query && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuery('');
                setOpen(true);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <MIcon name="close" className="text-[16px]" />
            </button>
          )}
        </div>
        {rightActions}
      </div>

      {open && results.length > 0 && (
        <div className="mt-1 bg-white border border-slate-200/80 rounded-lg shadow-md max-h-44 overflow-y-auto divide-y divide-slate-100 z-50">
          {results.map((item) => (
            <button
              key={`${item.name}-${item.lat}`}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect({ address: item.name, lat: item.lat, lng: item.lng });
                setQuery(item.name);
                setOpen(false);
              }}
              className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50/80 flex items-center gap-2 cursor-pointer transition"
            >
              <MIcon name="location_on" className="text-[16px] text-blue-500 shrink-0" />
              <span className="truncate font-normal text-slate-700">{item.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
