export interface GpsPoint {
  lat: number;
  lng: number;
  accuracy?: number;
  recordedAt?: string;
}

export interface TariffSnapshot {
  id: string;
  name: string;
  zone: string;
  base_fare: number;
  included_km?: number;
  per_km_rate: number;
  min_fare: number;
  free_wait_seconds: number;
  wait_rate_per_min: number;
  idle_wait_rate_per_min?: number;
  cancel_fee: number;
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in kilometers between two WGS84 coordinates.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Estimates urban driving distance from straight-line Haversine distance.
 */
export function estimateRoadDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const straight = haversineKm(lat1, lng1, lat2, lng2);
  return Math.max(0.5, Number((straight * 1.28).toFixed(2)));
}

/**
 * Validates and filters an incoming GPS point against the previous accepted point.
 * Prevents fake/noisy GPS jumps and duplicate coordinates from inflating the taximeter.
 */
export function evaluateGpsPoint(
  prev: GpsPoint | null,
  next: GpsPoint,
): { accepted: boolean; deltaKm: number; speedKmh: number; reason?: string } {
  if (
    !Number.isFinite(next.lat) ||
    !Number.isFinite(next.lng) ||
    Math.abs(next.lat) > 90 ||
    Math.abs(next.lng) > 180
  ) {
    return { accepted: false, deltaKm: 0, speedKmh: 0, reason: 'invalid_coords' };
  }

  const accuracy = next.accuracy ?? 10;
  if (accuracy > 50) {
    return { accepted: false, deltaKm: 0, speedKmh: 0, reason: 'low_accuracy' };
  }

  if (!prev) {
    return { accepted: true, deltaKm: 0, speedKmh: 0 };
  }

  const deltaKm = haversineKm(prev.lat, prev.lng, next.lat, next.lng);

  // Ignore duplicate or micro-jitter coordinates (< 3 meters)
  if (deltaKm < 0.003) {
    return { accepted: false, deltaKm: 0, speedKmh: 0, reason: 'duplicate_or_jitter' };
  }

  const prevTime = prev.recordedAt ? Date.parse(prev.recordedAt) : Date.now() - 3000;
  const nextTime = next.recordedAt ? Date.parse(next.recordedAt) : Date.now();
  const elapsedHours = Math.max((nextTime - prevTime) / 3600000, 1 / 3600); // min 1s
  const speedKmh = deltaKm / elapsedHours;

  // Reject impossible GPS teleports (> 180 km/h) or huge sudden jumps
  if (speedKmh > 180 || deltaKm > 2.5) {
    return { accepted: false, deltaKm: 0, speedKmh, reason: 'unrealistic_jump' };
  }

  return { accepted: true, deltaKm, speedKmh };
}

export function computeWaitingCharge(
  tariff: Pick<TariffSnapshot, 'free_wait_seconds' | 'wait_rate_per_min'>,
  waitingSeconds: number,
): { billableWaitSeconds: number; paidMinutes: number; waitingFee: number } {
  const billableWaitSeconds = Math.max(0, waitingSeconds - tariff.free_wait_seconds);
  if (billableWaitSeconds <= 0 || tariff.wait_rate_per_min <= 0) {
    return { billableWaitSeconds: 0, paidMinutes: 0, waitingFee: 0 };
  }
  const paidMinutes = Math.ceil(billableWaitSeconds / 60);
  const waitingFee = Math.round((billableWaitSeconds / 60) * tariff.wait_rate_per_min);
  return {
    billableWaitSeconds,
    paidMinutes,
    waitingFee,
  };
}

export function computeIdleWaitCharge(
  tariff: Pick<TariffSnapshot, 'wait_rate_per_min' | 'idle_wait_rate_per_min'>,
  idleSeconds: number,
): { idleMinutes: number; idleFee: number } {
  // Auto idle/stop threshold: after 30s stationary during trip, charges idle rate per minute
  const billableSec = Math.max(0, idleSeconds - 30);
  const rate = tariff.idle_wait_rate_per_min ?? Math.max(800, tariff.wait_rate_per_min + 300);
  if (billableSec <= 0 || rate <= 0) {
    return { idleMinutes: 0, idleFee: 0 };
  }
  const idleMinutes = Math.ceil(billableSec / 60);
  return {
    idleMinutes,
    idleFee: idleMinutes * rate,
  };
}

/**
 * Server-side tiered fare calculation:
 * - First `included_km` (default 2 km) is covered by `base_fare` (Standart: 5000 so'm, Komfort: 6000+ so'm).
 * - Each km beyond `included_km` is charged at `per_km_rate` (Standart: 1400 so'm/km, Komfort: 2400 so'm/km).
 * - Adds pre-trip paid waiting + in-trip auto idle/stop waiting charge.
 */
export function calculateFare(
  tariff: TariffSnapshot,
  distanceKm: number,
  waitingSeconds = 0,
  idleWaitSeconds = 0,
): number {
  const { waitingFee } = computeWaitingCharge(tariff, waitingSeconds);
  const { idleFee } = computeIdleWaitCharge(tariff, idleWaitSeconds);
  const includedKm = tariff.included_km ?? 2;
  const extraKm = Math.max(0, distanceKm - includedKm);
  const distanceFee = Math.round(extraKm * tariff.per_km_rate);
  const total = tariff.base_fare + distanceFee + waitingFee + idleFee;
  return Math.max(tariff.min_fare, Math.round(total / 100) * 100);
}

export interface RoadRouteOption {
  index: number;
  routeType: 'primary' | 'alternative';
  distanceKm: number;
  durationMin: number;
  geometry: [number, number][];
}

/**
 * Queries OSRM public driving directions API for primary + alternative road routes.
 * Falls back gracefully to urban road estimate if OSRM is unreachable.
 */
export async function fetchRoadRoutes(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): Promise<RoadRouteOption[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?overview=full&geometries=geojson&alternatives=true`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        routes?: Array<{
          distance: number;
          duration: number;
          geometry: { coordinates: [number, number][] };
        }>;
      };
      if (data.routes && data.routes.length > 0) {
        return data.routes.slice(0, 2).map((r, idx) => ({
          index: idx,
          routeType: idx === 0 ? 'primary' : 'alternative',
          distanceKm: Math.max(0.3, Number((r.distance / 1000).toFixed(2))),
          durationMin: Math.max(1, Math.round(r.duration / 60)),
          geometry: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
        }));
      }
    }
  } catch {
    // Fallback below
  }

  const distanceKm = estimateRoadDistanceKm(lat1, lng1, lat2, lng2);
  return [
    {
      index: 0,
      routeType: 'primary',
      distanceKm,
      durationMin: Math.max(2, Math.round(distanceKm * 2.4)),
      geometry: [
        [lat1, lng1],
        [lat2, lng2],
      ],
    },
  ];
}

export async function geocodeAddress(query: string): Promise<
  Array<{ name: string; lat: number; lng: number }>
> {
  const q = (query || '').trim();
  if (q.length < 2) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=uz&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'YagonaTaxi/1.0 (https://yagonataxi.uz)' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as any[];
    return (data || []).map((item) => ({
      name: String(item.display_name || '').split(',').slice(0, 3).join(',').trim(),
      lat: Number(Number(item.lat).toFixed(5)),
      lng: Number(Number(item.lon).toFixed(5)),
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'YagonaTaxi/1.0 (https://yagonataxi.uz)' },
    });
    if (!res.ok) return `GPS (${lat}, ${lng})`;
    const data = (await res.json()) as any;
    if (data?.display_name) {
      return String(data.display_name).split(',').slice(0, 3).join(',').trim();
    }
    return `GPS (${lat}, ${lng})`;
  } catch {
    return `GPS (${lat}, ${lng})`;
  } finally {
    clearTimeout(timer);
  }
}
