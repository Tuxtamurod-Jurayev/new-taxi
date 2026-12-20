import {
  ArrowLeft,
  Briefcase,
  Car,
  CarTaxiFront,
  CheckCircle2,
  CircleUserRound,
  Clock,
  Eye,
  EyeOff,
  Home,
  LocateFixed,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Navigation,
  Phone,
  Radio,
  RefreshCw,
  Search,
  SlidersHorizontal,
  WalletCards,
  WifiOff,
  X,
} from 'lucide-react';

const ICON_MAP: Record<string, any> = {
  local_taxi: CarTaxiFront,
  directions_car: Car,
  account_balance_wallet: WalletCards,
  person: CircleUserRound,
  refresh: RefreshCw,
  call: Phone,
  lock_clock: Lock,
  visibility: Eye,
  visibility_off: EyeOff,
  menu: Menu,
  search: Search,
  my_location: LocateFixed,
  close: X,
  arrow_back: ArrowLeft,
  home: Home,
  work: Briefcase,
  pin_drop: MapPin,
  location_on: MapPin,
  history: Clock,
  online: Radio,
  offline: WifiOff,
  navigation: Navigation,
  check_circle: CheckCircle2,
  sliders: SlidersHorizontal,
  logout: LogOut,
};

function parseSizePx(className: string): number {
  const match = className.match(/text-\[(\d+)px\]/);
  if (match) return Math.max(14, Number(match[1]));
  return 20;
}

export function MIcon({ name, className = '' }: { name: string; className?: string }) {
  const Icon = ICON_MAP[name] || Car;
  const size = parseSizePx(className);
  const cleanedClass = className.replace(/text-\[\d+px\]/g, '').trim();
  return <Icon size={size} strokeWidth={1.9} className={`shrink-0 ${cleanedClass}`} aria-hidden="true" />;
}
