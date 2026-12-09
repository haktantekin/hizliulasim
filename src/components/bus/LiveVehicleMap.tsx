'use client';

import { useEffect, useRef, useState, useMemo } from 'react';
import type { FeatureGroup, Map as LeafletMap } from 'leaflet';
import type { IETTDurakDetay, IETTHatOtoKonum } from '@/types/iett';
import { getIettLiveVehicleDirection } from '@/lib/iett-live-direction';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';

interface LiveVehicleMapProps {
  duraklar: IETTDurakDetay[];
  konumlar: IETTHatOtoKonum[];
  showRoute?: boolean;
}

const COLORS: Record<string, string> = {
  D: '#304269',
  G: '#6bb88c',
};

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export default function LiveVehicleMap({ duraklar, konumlar, showRoute = true }: LiveVehicleMapProps) {
  const directions = useMemo(() => {
    const dirSet = new Set(duraklar.map((d) => d.YON));
    return Array.from(dirSet);
  }, [duraklar]);

  const [preferredDirection, setPreferredDirection] = useState<string>('D');
  const selectedDirection = directions.includes(preferredDirection)
    ? preferredDirection
    : directions[0] ?? 'D';

  const DIRECTION_LABELS: Record<string, string> = { D: 'Gidiş', G: 'Dönüş' };

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const routeLayerRef = useRef<FeatureGroup | null>(null);
  const vehicleLayerRef = useRef<FeatureGroup | null>(null);
  const hasFittedVehicleBounds = useRef(false);
  const leafletRef = useRef<typeof import('leaflet') | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  // Initialize map once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;
    if (mapRef.current) return;
    const leafletContainer = container as HTMLDivElement & { _leaflet_id?: number | null };
    if (leafletContainer._leaflet_id) {
      leafletContainer._leaflet_id = null;
      container.innerHTML = '';
    }

    let cancelled = false;

    import('leaflet').then((L) => {
      if (cancelled || mapRef.current) return;
      if (leafletContainer._leaflet_id) return;

      if (typeof window !== 'undefined' && !document.getElementById('leaflet-css')) {
        const link = document.createElement('link');
        link.id = 'leaflet-css';
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }

      leafletRef.current = L;

      const map = L.map(container, {
        scrollWheelZoom: false,
        zoomControl: true,
      });
      compactLeafletAttribution(map);

      L.tileLayer(OPENSTREETMAP_TILE_URL, {
        maxZoom: 18,
        attribution: OPENSTREETMAP_ATTRIBUTION,
      }).addTo(map);

      mapRef.current = map;
      setIsLoaded(true);
    });

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      hasFittedVehicleBounds.current = false;
      setIsLoaded(false);
    };
  }, []);

  // Draw route polyline + stops
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L || !isLoaded || !showRoute) return;

    if (routeLayerRef.current) {
      map.removeLayer(routeLayerRef.current);
    }

    const stops = duraklar
      .filter((d) => d.YON === selectedDirection)
      .sort((a, b) => a.SIRANO - b.SIRANO);

    if (stops.length === 0) return;

    const group = L.featureGroup();
    const color = COLORS[selectedDirection] || '#304269';
    const latlngs = stops.map((s) => [s.YKOORDINATI, s.XKOORDINATI] as [number, number]);

    L.polyline(latlngs, { color, weight: 4, opacity: 0.5, dashArray: '8 4' }).addTo(group);

    stops.forEach((stop, idx) => {
      const isTerminal = idx === 0 || idx === stops.length - 1;
      L.circleMarker([stop.YKOORDINATI, stop.XKOORDINATI], {
        radius: isTerminal ? 6 : 3,
        fillColor: isTerminal ? color : '#ffffff',
        color,
        weight: isTerminal ? 3 : 1.5,
        opacity: 0.7,
        fillOpacity: 0.8,
      })
        .bindPopup(
          `<div style="font-size:12px"><strong>${escapeHtml(stop.DURAKADI)}</strong><br/><span style="color:#666">${stop.SIRANO}. durak</span></div>`,
          { closeButton: false }
        )
        .addTo(group);
    });

    group.addTo(map);
    routeLayerRef.current = group;
    map.fitBounds(group.getBounds(), { padding: [40, 40] });
  }, [duraklar, selectedDirection, isLoaded, showRoute]);

  // Update vehicle markers (runs on every konumlar change without re-drawing route)
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L || !isLoaded) return;

    if (vehicleLayerRef.current) {
      map.removeLayer(vehicleLayerRef.current);
    }

    const vehicles = showRoute ? konumlar.filter((vehicle) => getIettLiveVehicleDirection(vehicle) === selectedDirection) : konumlar;
    if (vehicles.length === 0) return;

    const group = L.featureGroup();

    // Build durak name lookup
    const durakMap = new Map<string, string>();
    for (const d of duraklar) {
      durakMap.set(d.DURAKKODU, d.DURAKADI);
    }

    vehicles.forEach((v) => {
      const lat = parseFloat(v.enlem);
      const lng = parseFloat(v.boylam);
      if (!isFinite(lat) || !isFinite(lng)) return;

      const yakinDurakAdi = durakMap.get(v.yakinDurakKodu) || v.yakinDurakKodu;
      const timeStr = v.son_konum_zamani ? v.son_konum_zamani.split(' ')[1]?.substring(0, 5) : '';
      const safeDoorNumber = escapeHtml(v.kapino || 'Araç');
      const safeStopName = escapeHtml(yakinDurakAdi || 'Bilinmiyor');
      const safeTime = escapeHtml(timeStr || '');

      // Bus icon using divIcon
      const busIcon = L.divIcon({
        className: 'live-bus-marker',
        html: `<div style="
          background: #ef4444;
          color: white;
          font-size: 11px;
          font-weight: 700;
          padding: 3px 6px;
          border-radius: 6px;
          border: 2px solid white;
          box-shadow: 0 2px 6px rgba(0,0,0,0.35);
          white-space: nowrap;
          display: flex;
          align-items: center;
          gap: 3px;
          transform: translate(-50%, -50%);
        ">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6v6"/><path d="M16 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H6c-1.1 0-2.1.8-2.4 1.8l-1.4 5c-.1.4-.2.8-.2 1.2 0 .4.1.8.2 1.2C2.5 16.3 3 18 3 18h3"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>
          ${safeDoorNumber}
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      L.marker([lat, lng], { icon: busIcon })
        .bindPopup(
          `<div style="font-size:12px;min-width:150px">
            <strong>🚌 ${safeDoorNumber}</strong><br/>
            <span style="color:#666">Yakın Durak: ${safeStopName}</span>
            ${safeTime ? `<br/><span style="color:#999">Son Konum: ${safeTime}</span>` : ''}
          </div>`,
          { closeButton: false }
        )
        .addTo(group);
    });

    group.addTo(map);
    vehicleLayerRef.current = group;
    const bounds = group.getBounds();
    if (!showRoute && !hasFittedVehicleBounds.current && bounds.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      hasFittedVehicleBounds.current = true;
    }
  }, [konumlar, duraklar, selectedDirection, isLoaded, showRoute]);

  return (
    <div className="space-y-2">
      {showRoute && directions.length > 1 && (
        <div className="flex gap-2">
          {directions.map((dir) => (
            <button
              key={dir}
              onClick={() => setPreferredDirection(dir)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                selectedDirection === dir
                  ? 'bg-brand-soft-blue text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {DIRECTION_LABELS[dir] || dir}
            </button>
          ))}
        </div>
      )}
      <MapFullscreenFrame onFullscreenChange={() => mapRef.current?.invalidateSize()}>
        <div
          ref={mapContainerRef}
          className="map-fullscreen-canvas h-[350px] w-full overflow-hidden rounded-xl border border-gray-200 md:h-[450px]"
          style={{ background: isLoaded ? 'transparent' : '#f3f4f6' }}
        />
      </MapFullscreenFrame>
    </div>
  );
}
