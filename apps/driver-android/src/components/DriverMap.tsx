import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface LatLng {
  lat: number;
  lng: number;
}

interface DriverMapProps {
  driverPos: LatLng | null;
  targetPos: LatLng | null;
  targetLabel?: string;
  targetType?: 'pickup' | 'dropoff' | 'idle';
  routeGeometry?: Array<[number, number]>;
}

function calcBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function makeIdlePinIcon() {
  return L.divIcon({
    className: '',
    html: `<div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;">
      <div style="position:absolute;width:32px;height:32px;border-radius:9999px;background:rgba(22,163,74,0.25);"></div>
      <div style="width:24px;height:24px;border-radius:9999px;background:#16A34A;color:#FFFFFF;border:2.5px solid #FFFFFF;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;box-shadow:0 4px 10px rgba(0,0,0,.25);">A</div>
    </div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function shortestAngle(from: number, to: number): number {
  const diff = ((to - from + 540) % 360) - 180;
  return from + diff;
}

function makeMovingCarIcon(heading = 0, inTrip = false) {
  const body = inTrip ? '#16A34A' : '#FFC107';
  const roof = inTrip ? '#DCFCE7' : '#0F172A';
  const stroke = inTrip ? '#14532D' : '#0F172A';
  return L.divIcon({
    className: '',
    html: `<div style="width:42px;height:42px;border-radius:9999px;background:rgba(255,255,255,0.92);border:2.5px solid ${body};box-shadow:0 6px 16px rgba(15,23,42,.24);display:flex;align-items:center;justify-content:center;transform:rotate(${heading}deg);transition:transform .35s ease;">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <rect x="6.5" y="2.5" width="11" height="19" rx="4.5" fill="${body}" stroke="${stroke}" stroke-width="1.3"/>
        <rect x="8.2" y="5.5" width="7.6" height="4.2" rx="1.2" fill="${roof}"/>
        <rect x="8.5" y="14.2" width="7" height="3.2" rx="1" fill="${roof}"/>
        <rect x="9.8" y="10.4" width="4.4" height="2.4" rx="0.6" fill="#FFFFFF" stroke="${stroke}" stroke-width="0.6"/>
        <circle cx="8.2" cy="3.6" r="0.9" fill="#FFFFFF"/>
        <circle cx="15.8" cy="3.6" r="0.9" fill="#FFFFFF"/>
      </svg>
    </div>`,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
  });
}

export function DriverMap({
  driverPos,
  targetPos,
  targetLabel = 'Manzil',
  targetType = 'pickup',
  routeGeometry,
}: DriverMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const driverMarkerRef = useRef<L.Marker | null>(null);
  const lastPosRef = useRef<{ lat: number; lng: number; heading: number } | null>(null);
  const animRef = useRef<number | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const center: [number, number] = driverPos
      ? [driverPos.lat, driverPos.lng]
      : targetPos
        ? [targetPos.lat, targetPos.lng]
        : [41.3111, 69.2797];

    const map = L.map(containerRef.current, {
      center,
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
      touchZoom: true,
    });

    const tile = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);
    tile.on('tileerror', (ev: any) => {
      const img = ev?.tile as HTMLImageElement | undefined;
      const coords = ev?.coords;
      if (!img || !coords || img.dataset.fallbackUsed) return;
      img.dataset.fallbackUsed = '1';
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${coords.z}/${coords.y}/${coords.x}`;
    });

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    routeLayerRef.current = group;

    const t1 = setTimeout(() => map.invalidateSize(), 150);
    const t2 = setTimeout(() => map.invalidateSize(), 600);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(containerRef.current);
    }

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ro?.disconnect();
      if (animRef.current) cancelAnimationFrame(animRef.current);
      map.remove();
      mapRef.current = null;
      routeLayerRef.current = null;
      driverMarkerRef.current = null;
      lastPosRef.current = null;
    };
  }, []);

  // Route & Target markers
  useEffect(() => {
    const map = mapRef.current;
    const group = routeLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const boundsPts: L.LatLngExpression[] = [];

    if (routeGeometry && routeGeometry.length > 1) {
      const lineColor = targetType === 'dropoff' ? '#F59E0B' : '#16A34A';
      L.polyline(routeGeometry, {
        color: '#FFFFFF',
        weight: 8,
        opacity: 0.75,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
      L.polyline(routeGeometry, {
        color: lineColor,
        weight: 5,
        opacity: 0.95,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
      routeGeometry.forEach((p) => boundsPts.push(p));
    } else if (driverPos && targetPos) {
      L.polyline(
        [
          [driverPos.lat, driverPos.lng],
          [targetPos.lat, targetPos.lng],
        ],
        {
          color: targetType === 'dropoff' ? '#F59E0B' : '#16A34A',
          weight: 4.5,
          dashArray: '8 8',
          opacity: 0.9,
        },
      ).addTo(group);
    }

    if (driverPos) boundsPts.push([driverPos.lat, driverPos.lng]);

    if (targetPos && targetType !== 'idle') {
      const bg = targetType === 'pickup' ? '#16A34A' : '#FFC107';
      const fg = targetType === 'pickup' ? '#FFFFFF' : '#0F172A';
      const letter = targetType === 'pickup' ? 'A' : 'B';
      const pinIcon = L.divIcon({
        className: '',
        html: `<div style="width:30px;height:30px;border-radius:9999px;background:${bg};color:${fg};border:3px solid #FFFFFF;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;box-shadow:0 4px 12px rgba(15,23,42,.28)">${letter}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      L.marker([targetPos.lat, targetPos.lng], { icon: pinIcon })
        .bindPopup(targetLabel)
        .addTo(group);
      boundsPts.push([targetPos.lat, targetPos.lng]);
    }

    if (boundsPts.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPts), { padding: [42, 42], maxZoom: 16 });
    } else if (boundsPts.length === 1) {
      map.setView(boundsPts[0], 15, { animate: true });
    }
    map.invalidateSize();
  }, [targetPos?.lat, targetPos?.lng, targetType, routeGeometry, targetLabel]);

  // Smooth Yandex-style animated driver marker with automatic bearing rotation
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!driverPos) {
      if (driverMarkerRef.current) {
        driverMarkerRef.current.remove();
        driverMarkerRef.current = null;
        lastPosRef.current = null;
      }
      return;
    }

    const prev = lastPosRef.current;
    const moved =
      prev &&
      (Math.abs(prev.lat - driverPos.lat) > 0.000015 ||
        Math.abs(prev.lng - driverPos.lng) > 0.000015);
    const heading = moved
      ? shortestAngle(prev?.heading ?? 0, calcBearing(prev!.lat, prev!.lng, driverPos.lat, driverPos.lng))
      : prev?.heading ?? 0;

    if (!driverMarkerRef.current) {
      driverMarkerRef.current = L.marker([driverPos.lat, driverPos.lng], {
        icon:
          targetType === 'idle'
            ? makeIdlePinIcon()
            : makeMovingCarIcon(heading, targetType === 'dropoff'),
      }).addTo(map);
    } else {
      driverMarkerRef.current.setIcon(
        targetType === 'idle'
          ? makeIdlePinIcon()
          : makeMovingCarIcon(heading, targetType === 'dropoff'),
      );
      if (moved && prev) {
        if (animRef.current) cancelAnimationFrame(animRef.current);
        const startLat = prev.lat;
        const startLng = prev.lng;
        const endLat = driverPos.lat;
        const endLng = driverPos.lng;
        const startTime = performance.now();
        const duration = 1200;
        const step = (now: number) => {
          const t = Math.min(1, (now - startTime) / duration);
          const ease = 1 - Math.pow(1 - t, 3);
          driverMarkerRef.current?.setLatLng([
            startLat + (endLat - startLat) * ease,
            startLng + (endLng - startLng) * ease,
          ]);
          if (t < 1) animRef.current = requestAnimationFrame(step);
        };
        animRef.current = requestAnimationFrame(step);
      } else {
        driverMarkerRef.current.setLatLng([driverPos.lat, driverPos.lng]);
      }
    }

    lastPosRef.current = { lat: driverPos.lat, lng: driverPos.lng, heading };
  }, [driverPos?.lat, driverPos?.lng, targetType]);

  return <div ref={containerRef} className="w-full h-full z-10 bg-[#E5E7EB]" />;
}
