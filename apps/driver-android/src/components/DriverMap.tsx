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
  targetType?: 'pickup' | 'dropoff';
  routeGeometry?: Array<[number, number]>;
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
  const layerRef = useRef<L.LayerGroup | null>(null);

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
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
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
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const boundsPts: L.LatLngExpression[] = [];

    if (routeGeometry && routeGeometry.length > 1) {
      L.polyline(routeGeometry, {
        color: targetType === 'pickup' ? '#2878D0' : '#16A36A',
        weight: 5,
        opacity: 0.9,
      }).addTo(group);
      routeGeometry.forEach((p) => boundsPts.push(p));
    } else if (driverPos && targetPos) {
      L.polyline(
        [
          [driverPos.lat, driverPos.lng],
          [targetPos.lat, targetPos.lng],
        ],
        {
          color: targetType === 'pickup' ? '#2878D0' : '#16A36A',
          weight: 4,
          dashArray: '6 6',
          opacity: 0.85,
        },
      ).addTo(group);
    }

    if (driverPos) {
      const drvIcon = L.divIcon({
        className: 'yagona-driver-self',
        html: `<div style="width:28px;height:28px;border-radius:999px;background:#171717;border:2.5px solid #FFC107;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,0.3)"><svg width="16" height="16" viewBox="0 0 24 24" fill="#FFC107"><path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z"/></svg></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([driverPos.lat, driverPos.lng], { icon: drvIcon })
        .bindPopup('Sizning joylashuvingiz')
        .addTo(group);
      boundsPts.push([driverPos.lat, driverPos.lng]);
    }

    if (targetPos) {
      const bg = targetType === 'pickup' ? '#16A36A' : '#FFC107';
      const fg = targetType === 'pickup' ? '#FFFFFF' : '#171717';
      const letter = targetType === 'pickup' ? 'A' : 'B';
      const pinIcon = L.divIcon({
        className: 'yagona-target-pin',
        html: `<div style="width:28px;height:28px;border-radius:999px;background:${bg};color:${fg};border:2.5px solid #FFFFFF;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;box-shadow:0 4px 10px rgba(0,0,0,0.28)">${letter}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([targetPos.lat, targetPos.lng], { icon: pinIcon })
        .bindPopup(targetLabel)
        .addTo(group);
      boundsPts.push([targetPos.lat, targetPos.lng]);
    }

    if (boundsPts.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPts), { padding: [36, 36], maxZoom: 16 });
    } else if (boundsPts.length === 1) {
      map.setView(boundsPts[0], 15, { animate: true });
    }
  }, [driverPos?.lat, driverPos?.lng, targetPos?.lat, targetPos?.lng, targetType, routeGeometry]);

  return <div ref={containerRef} className="w-full h-full z-10" />;
}
