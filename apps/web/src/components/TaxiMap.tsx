import { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapDriver {
  driver_id?: string;
  id?: string;
  lat: number;
  lng: number;
  model?: string;
  brand?: string;
  plate_number?: string;
  driver_name?: string;
  distanceKm?: number;
  etaMinutes?: number;
  is_online?: number;
}

interface TaxiMapProps {
  center?: [number, number];
  pickup?: { lat: number; lng: number; label?: string } | null;
  dropoff?: { lat: number; lng: number; label?: string } | null;
  activeDriver?: { lat: number; lng: number; label?: string } | null;
  showApproachLine?: boolean;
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

function makeCircleIcon(color: string, label: string) {
  return L.divIcon({
    className: '',
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;color:#0f172a;font-weight:800;font-size:11px;">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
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

function makeCarIcon(bgColor = '#fef08a', stroke = '#1e293b', heading = 0) {
  return L.divIcon({
    className: '',
    html: `<div style="width:36px;height:36px;border-radius:9999px;background:${bgColor};border:2.5px solid #ffffff;box-shadow:0 4px 14px rgba(15,23,42,.22);display:flex;align-items:center;justify-content:center;transform:rotate(${heading}deg);transition:transform .25s ease;">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="${stroke}" stroke="${stroke}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="6" y="3" width="12" height="18" rx="4" fill="${stroke}" />
        <rect x="8" y="6" width="8" height="4" rx="1" fill="#ffffff" />
        <rect x="8" y="14" width="8" height="3.5" rx="1" fill="#ffffff" />
        <circle cx="8" cy="4.2" r="0.8" fill="#fef08a" />
        <circle cx="16" cy="4.2" r="0.8" fill="#fef08a" />
      </svg>
    </div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

export function TaxiMap({
  center = [41.3111, 69.2797],
  pickup,
  dropoff,
  activeDriver,
  showApproachLine = false,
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
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = group;

    return () => {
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
      L.marker([pickup.lat, pickup.lng], {
        icon: makeCircleIcon('#22c55e', 'A'),
      })
        .bindPopup(pickup.label || 'Boshlang‘ich manzil')
        .addTo(group);
      bounds.push([pickup.lat, pickup.lng]);
    }

    if (dropoff) {
      L.marker([dropoff.lat, dropoff.lng], {
        icon: makeCircleIcon('#facc15', 'B'),
      })
        .bindPopup(dropoff.label || 'Borish manzili')
        .addTo(group);
      bounds.push([dropoff.lat, dropoff.lng]);
    }

    if (routes.length > 0) {
      routes.forEach((rt) => {
        const isSelected = rt.index === selectedRouteIndex;
        L.polyline(rt.geometry, {
          color: isSelected ? '#16a34a' : '#94a3b8',
          weight: isSelected ? 5 : 4,
          dashArray: isSelected ? undefined : '6 6',
          opacity: isSelected ? 0.92 : 0.65,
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
        ? calcBearing(prevPos!.lat, prevPos!.lng, activeDriver.lat, activeDriver.lng)
        : prevPos?.heading ?? 0;

      if (!activeMarkerRef.current) {
        activeMarkerRef.current = L.marker([activeDriver.lat, activeDriver.lng], {
          icon: makeCarIcon('#fde047', '#0f172a', nextHeading),
        })
          .bindPopup(activeDriver.label || 'Haydovchi')
          .addTo(map);
        lastActivePosRef.current = { lat: activeDriver.lat, lng: activeDriver.lng, heading: nextHeading };
      } else {
        activeMarkerRef.current.setIcon(makeCarIcon('#fde047', '#0f172a', nextHeading));
        if (moved && prevPos) {
          if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
          const startLat = prevPos.lat;
          const startLng = prevPos.lng;
          const endLat = activeDriver.lat;
          const endLng = activeDriver.lng;
          const startTime = performance.now();
          const durationMs = 900;
          const step = (now: number) => {
            const t = Math.min(1, (now - startTime) / durationMs);
            const curLat = startLat + (endLat - startLat) * t;
            const curLng = startLng + (endLng - startLng) * t;
            activeMarkerRef.current?.setLatLng([curLat, curLng]);
            if (t < 1) {
              animFrameRef.current = requestAnimationFrame(step);
            }
          };
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          activeMarkerRef.current.setLatLng([activeDriver.lat, activeDriver.lng]);
        }
        lastActivePosRef.current = { lat: activeDriver.lat, lng: activeDriver.lng, heading: nextHeading };
      }

      bounds.push([activeDriver.lat, activeDriver.lng]);

      if (showApproachLine && pickup) {
        L.polyline(
          [
            [activeDriver.lat, activeDriver.lng],
            [pickup.lat, pickup.lng],
          ],
          { color: '#2563eb', weight: 4, dashArray: '6 6', opacity: 0.9 },
        ).addTo(group);
      }
    } else if (activeMarkerRef.current) {
      activeMarkerRef.current.remove();
      activeMarkerRef.current = null;
      lastActivePosRef.current = null;
    }

    for (const d of nearbyDrivers) {
      const distInfo =
        d.distanceKm !== undefined ? ` • ${d.distanceKm} km (~${d.etaMinutes} daq)` : '';
      L.marker([d.lat, d.lng], {
        icon: makeCarIcon(
          d.is_online === 0 ? '#cbd5e1' : '#dbeafe',
          d.is_online === 0 ? '#475569' : '#1d4ed8',
        ),
      })
        .bindPopup(
          `<b>${d.brand || ''} ${d.model || 'Taksi'}</b><br/>${d.plate_number || ''}${distInfo}`,
        )
        .addTo(group);
    }

    if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15, animate: true });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 14, { animate: true });
    }
  }, [pickup, dropoff, activeDriver, showApproachLine, routes, selectedRouteIndex, nearbyDrivers]);

  return <div ref={containerRef} className={className} />;
}
