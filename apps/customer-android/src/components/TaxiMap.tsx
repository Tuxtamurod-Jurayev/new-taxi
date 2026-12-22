import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapDriver {
  driver_id?: string;
  id?: string;
  lat: number;
  lng: number;
  model?: string;
  brand?: string;
  plate_number?: string;
  distanceKm?: number;
  etaMinutes?: number;
}

interface TaxiMapProps {
  center?: [number, number];
  pickup?: { lat: number; lng: number; label?: string } | null;
  dropoff?: { lat: number; lng: number; label?: string } | null;
  activeDriver?: { lat: number; lng: number; label?: string } | null;
  showApproachLine?: boolean;
  approachRoute?: Array<[number, number]>;
  routes?: Array<{
    index: number;
    routeType: string;
    geometry: [number, number][];
  }>;
  selectedRouteIndex?: number;
  nearbyDrivers?: MapDriver[];
  onMapClick?: (lat: number, lng: number) => void;
  className?: string;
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

function shortestAngle(from: number, to: number): number {
  const diff = ((to - from + 540) % 360) - 180;
  return from + diff;
}

function makeCircleIcon(color: string, label: string) {
  return L.divIcon({
    className: '',
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#0f172a;font-weight:700;font-size:11px;">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function makeCarIcon(bgColor = '#FFC107', stroke = '#171717', heading = 0) {
  return L.divIcon({
    className: '',
    html: `<div style="width:40px;height:40px;border-radius:9999px;background:#ffffff;border:2.5px solid ${bgColor};box-shadow:0 6px 16px rgba(15,23,42,.28);display:flex;align-items:center;justify-content:center;transform:rotate(${heading}deg);transition:transform .3s ease;">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <rect x="6.5" y="2.5" width="11" height="19" rx="4.5" fill="${bgColor}" stroke="${stroke}" stroke-width="1.4"/>
        <rect x="8.2" y="5.5" width="7.6" height="4.2" rx="1.2" fill="${stroke}"/>
        <rect x="8.5" y="14.2" width="7" height="3.2" rx="1" fill="${stroke}"/>
        <rect x="9.8" y="10.4" width="4.4" height="2.4" rx="0.6" fill="#ffffff" stroke="${stroke}" stroke-width="0.7"/>
        <circle cx="8.2" cy="3.6" r="0.9" fill="#ffffff"/>
        <circle cx="15.8" cy="3.6" r="0.9" fill="#ffffff"/>
      </svg>
    </div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

export function TaxiMap({
  center = [41.3111, 69.2797],
  pickup,
  dropoff,
  activeDriver,
  showApproachLine = false,
  approachRoute,
  routes = [],
  selectedRouteIndex = 0,
  nearbyDrivers = [],
  onMapClick,
  className = 'h-full w-full',
}: TaxiMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const activeMarkerRef = useRef<L.Marker | null>(null);
  const lastActivePosRef = useRef<{ lat: number; lng: number; heading: number } | null>(null);
  const animFrameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center,
      zoom: 14,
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
    layerRef.current = group;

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
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !onMapClick) return;
    const handler = (e: L.LeafletMouseEvent) => {
      onMapClick(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5)));
    };
    map.on('click', handler);
    return () => {
      map.off('click', handler);
    };
  }, [onMapClick]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: [number, number][] = [];

    if (pickup) {
      L.marker([pickup.lat, pickup.lng], { icon: makeCircleIcon('#22c55e', 'A') })
        .bindPopup(pickup.label || 'Hozirgi manzil')
        .addTo(group);
      bounds.push([pickup.lat, pickup.lng]);
    }

    if (dropoff) {
      L.marker([dropoff.lat, dropoff.lng], { icon: makeCircleIcon('#facc15', 'B') })
        .bindPopup(dropoff.label || 'Borish manzili')
        .addTo(group);
      bounds.push([dropoff.lat, dropoff.lng]);
    }

    if (routes.length > 0) {
      routes.forEach((rt) => {
        const isSelected = rt.index === selectedRouteIndex;
        if (isSelected) {
          L.polyline(rt.geometry, {
            color: '#FFFFFF',
            weight: 8,
            opacity: 0.78,
            lineJoin: 'round',
            lineCap: 'round',
          }).addTo(group);
        }
        L.polyline(rt.geometry, {
          color: isSelected ? '#16a34a' : '#94a3b8',
          weight: isSelected ? 5 : 4,
          dashArray: isSelected ? undefined : '6 6',
          opacity: isSelected ? 0.95 : 0.65,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(group);
      });
    } else if (pickup && dropoff) {
      L.polyline(
        [
          [pickup.lat, pickup.lng],
          [dropoff.lat, dropoff.lng],
        ],
        { color: '#16a34a', weight: 5, opacity: 0.9 },
      ).addTo(group);
    }

    if (activeDriver) {
      const prevPos = lastActivePosRef.current;
      const moved =
        prevPos &&
        (Math.abs(prevPos.lat - activeDriver.lat) > 0.00001 ||
          Math.abs(prevPos.lng - activeDriver.lng) > 0.00001);
      const nextHeading = moved
        ? shortestAngle(prevPos?.heading ?? 0, calcBearing(prevPos!.lat, prevPos!.lng, activeDriver.lat, activeDriver.lng))
        : prevPos?.heading ?? 0;

      if (!activeMarkerRef.current) {
        activeMarkerRef.current = L.marker([activeDriver.lat, activeDriver.lng], {
          icon: makeCarIcon('#FFC107', '#0f172a', nextHeading),
        })
          .bindPopup(activeDriver.label || 'Haydovchi')
          .addTo(map);
      } else {
        activeMarkerRef.current.setIcon(makeCarIcon('#FFC107', '#0f172a', nextHeading));
        if (moved && prevPos) {
          if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
          const startLat = prevPos.lat;
          const startLng = prevPos.lng;
          const endLat = activeDriver.lat;
          const endLng = activeDriver.lng;
          const startTime = performance.now();
          const durationMs = 1500;
          const step = (now: number) => {
            const t = Math.min(1, (now - startTime) / durationMs);
            const ease = 1 - Math.pow(1 - t, 3);
            const curLat = startLat + (endLat - startLat) * ease;
            const curLng = startLng + (endLng - startLng) * ease;
            activeMarkerRef.current?.setLatLng([curLat, curLng]);
            if (t < 1) animFrameRef.current = requestAnimationFrame(step);
          };
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          activeMarkerRef.current.setLatLng([activeDriver.lat, activeDriver.lng]);
        }
      }
      lastActivePosRef.current = { lat: activeDriver.lat, lng: activeDriver.lng, heading: nextHeading };
      bounds.push([activeDriver.lat, activeDriver.lng]);

      if (showApproachLine && pickup) {
        if (approachRoute && approachRoute.length > 1) {
          L.polyline(approachRoute, {
            color: '#FFFFFF',
            weight: 8,
            opacity: 0.78,
            lineJoin: 'round',
            lineCap: 'round',
          }).addTo(group);
          L.polyline(approachRoute, {
            color: '#2563eb',
            weight: 5,
            opacity: 0.95,
            lineJoin: 'round',
            lineCap: 'round',
          }).addTo(group);
        } else {
          L.polyline(
            [
              [activeDriver.lat, activeDriver.lng],
              [pickup.lat, pickup.lng],
            ],
            { color: '#2563eb', weight: 4, dashArray: '6 6', opacity: 0.9 },
          ).addTo(group);
        }
      }
    } else if (activeMarkerRef.current) {
      activeMarkerRef.current.remove();
      activeMarkerRef.current = null;
      lastActivePosRef.current = null;
    }

    for (const d of nearbyDrivers) {
      L.marker([d.lat, d.lng], {
        icon: makeCarIcon('#dbeafe', '#1d4ed8', 0),
      })
        .bindPopup(`${d.brand || ''} ${d.model || 'Taksi'} • ${d.plate_number || ''}`)
        .addTo(group);
    }

    if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15, animate: true });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 14, { animate: true });
    }
  }, [pickup, dropoff, activeDriver, showApproachLine, approachRoute, routes, selectedRouteIndex, nearbyDrivers]);

  return <div ref={containerRef} className={`${className} z-10 bg-[#E5E7EB]`} />;
}
