import {
  RiAdminFill,
  RiAlertFill,
  RiArrowLeftLine,
  RiArrowUpDownLine,
  RiBellFill,
  RiBriefcase4Fill,
  RiCarFill,
  RiCheckboxCircleFill,
  RiCloseCircleFill,
  RiCloseLine,
  RiCompass3Fill,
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
  RiNavigationFill,
  RiPhoneFill,
  RiRadioFill,
  RiRefreshLine,
  RiSearchLine,
  RiSendPlaneFill,
  RiStarFill,
  RiTaxiFill,
  RiTimeFill,
  RiTimerFill,
  RiTruckFill,
  RiUser3Fill,
  RiWallet3Fill,
  RiWifiFill,
  RiWifiOffFill,
} from 'react-icons/ri';
import { FaSnowflake } from 'react-icons/fa6';

const ICON_MAP: Record<string, any> = {
  admin_panel_settings: RiAdminFill,
  local_taxi: RiTaxiFill,
  directions_car: RiCarFill,
  local_shipping: RiTruckFill,
  account_balance_wallet: RiWallet3Fill,
  person: RiUser3Fill,
  call: RiPhoneFill,
  lock: RiLock2Fill,
  lock_clock: RiLock2Fill,
  logout: RiLogoutBoxRFill,
  visibility: RiEyeFill,
  visibility_off: RiEyeOffFill,
  menu: RiMenuLine,
  search: RiSearchLine,
  my_location: RiFocus3Fill,
  close: RiCloseLine,
  cancel: RiCloseCircleFill,
  arrow_back: RiArrowLeftLine,
  home: RiHome5Fill,
  work: RiBriefcase4Fill,
  pin_drop: RiMapPin2Fill,
  location_on: RiMapPin2Fill,
  history: RiHistoryFill,
  schedule: RiTimeFill,
  timer: RiTimerFill,
  online: RiRadioFill,
  offline: RiWifiOffFill,
  wifi: RiWifiFill,
  wifi_off: RiWifiOffFill,
  navigation: RiNavigationFill,
  near_me: RiCompass3Fill,
  check_circle: RiCheckboxCircleFill,
  sliders: RiEqualizerFill,
  refresh: RiRefreshLine,
  sync: RiRefreshLine,
  swap_vert: RiArrowUpDownLine,
  star: RiStarFill,
  report_problem: RiAlertFill,
  notifications_active: RiBellFill,
  send: RiSendPlaneFill,
  ac_unit: FaSnowflake,
};

function parseSizePx(className: string): number {
  const match = className.match(/text-\[(\d+)px\]/);
  if (match) return Math.max(14, Number(match[1]));
  return 18;
}

interface MIconProps {
  name: string;
  className?: string;
  filled?: boolean;
}

export function MIcon({ name, className = '' }: MIconProps) {
  const Icon = ICON_MAP[name] || RiCarFill;
  const size = parseSizePx(className);
  const cleanedClass = className.replace(/text-\[\d+px\]/g, '').trim();
  return <Icon size={size} className={`shrink-0 ${cleanedClass}`} aria-hidden="true" />;
}
