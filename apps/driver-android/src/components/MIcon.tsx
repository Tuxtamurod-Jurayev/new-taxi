import {
  RiArrowLeftLine,
  RiBriefcase4Fill,
  RiCarFill,
  RiCheckboxCircleFill,
  RiCloseLine,
  RiEqualizerFill,
  RiEyeFill,
  RiEyeOffFill,
  RiFocus3Fill,
  RiHistoryFill,
  RiHome5Fill,
  RiLock2Fill,
  RiLogoutBoxRFill,
  RiMapPin2Fill,
  RiMenuLine,
  RiMessage3Fill,
  RiNavigationFill,
  RiPhoneFill,
  RiRadioButtonFill,
  RiRefreshLine,
  RiSearchLine,
  RiSendPlaneFill,
  RiShutDownLine,
  RiTaxiFill,
  RiUser3Fill,
  RiWallet3Fill,
  RiWifiOffFill,
} from 'react-icons/ri';

const ICON_MAP: Record<string, any> = {
  local_taxi: RiTaxiFill,
  directions_car: RiCarFill,
  account_balance_wallet: RiWallet3Fill,
  person: RiUser3Fill,
  call: RiPhoneFill,
  chat: RiMessage3Fill,
  send: RiSendPlaneFill,
  lock_clock: RiLock2Fill,
  visibility: RiEyeFill,
  visibility_off: RiEyeOffFill,
  menu: RiMenuLine,
  search: RiSearchLine,
  my_location: RiFocus3Fill,
  close: RiCloseLine,
  arrow_back: RiArrowLeftLine,
  home: RiHome5Fill,
  work: RiBriefcase4Fill,
  pin_drop: RiMapPin2Fill,
  location_on: RiMapPin2Fill,
  history: RiHistoryFill,
  online: RiRadioButtonFill,
  offline: RiShutDownLine,
  navigation: RiNavigationFill,
  check_circle: RiCheckboxCircleFill,
  sliders: RiEqualizerFill,
  logout: RiLogoutBoxRFill,
  refresh: RiRefreshLine,
};

function parseSizePx(className: string): number {
  const match = className.match(/text-\[(\d+)px\]/);
  if (match) return Math.max(14, Number(match[1]));
  return 20;
}

export function MIcon({ name, className = '' }: { name: string; className?: string }) {
  const Icon = ICON_MAP[name] || RiCarFill;
  const size = parseSizePx(className);
  const cleanedClass = className.replace(/text-\[\d+px\]/g, '').trim();
  return <Icon size={size} className={`shrink-0 ${cleanedClass}`} aria-hidden="true" />;
}
