'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import type { EskisehirMapRoute } from '@/lib/eskisehirBus';
import { decodeGooglePolyline } from '@/lib/transit/walking-route';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';

type MapLayers = { map: L.Map; route: L.FeatureGroup };

const routeColors = { outbound: '#304269', return: '#087b71' };

function stopMarker(stop: EskisehirMapRoute['stops'][number], order: number, terminal: boolean, color: string) {
  const pin = document.createElement('span');
  pin.className = `pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-sm ${terminal ? 'size-4' : 'size-3'}`;
  pin.style.backgroundColor = terminal ? color : '#fff';
  pin.style.borderColor = terminal ? '#fff' : color;
  pin.setAttribute('aria-hidden', 'true');

  const popup = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = stop.name;
  const detail = document.createElement('div');
  detail.className = 'text-xs text-gray-600';
  detail.textContent = `${order}. durak${stop.code ? ` · ${stop.code}` : ''}`;
  popup.append(name, detail);

  const label = `${order}. durak, ${stop.name}`;
  const marker = L.marker([stop.latitude, stop.longitude], {
    title: label,
    riseOnHover: true,
    icon: L.divIcon({
      className: 'rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-soft-blue',
      html: pin,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      popupAnchor: [0, -8],
    }),
  }).bindPopup(popup);

  marker.on('add', () => {
    const icon = marker.getElement();
    icon?.setAttribute('aria-label', label);
    icon?.addEventListener('keydown', event => {
      if (event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      marker.openPopup();
    });
  });

  return marker;
}

export default function EskisehirRouteLeaflet({ route }: { route: EskisehirMapRoute }) {
  const container = useRef<HTMLDivElement>(null);
  const layers = useRef<MapLayers | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const map = L.map(container.current, { scrollWheelZoom: false, zoomControl: false });
    L.control.zoom({ zoomInTitle: 'Yakınlaştır', zoomOutTitle: 'Uzaklaştır' }).addTo(map);
    compactLeafletAttribution(map);
    L.tileLayer(OPENSTREETMAP_TILE_URL, { maxZoom: 18, attribution: OPENSTREETMAP_ATTRIBUTION }).addTo(map);
    layers.current = { map, route: L.featureGroup().addTo(map) };

    return () => {
      layers.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    if (!layers.current) return;
    const { map, route: overlay } = layers.current;
    overlay.clearLayers();

    const color = routeColors[route.direction];
    const path: L.LatLngTuple[] = decodeGooglePolyline(route.polyline);
    L.polyline(path, { color, weight: 5, opacity: 0.88, smoothFactor: 0, interactive: false }).addTo(overlay);
    route.stops.forEach((stop, index) => {
      stopMarker(stop, index + 1, index === 0 || index === route.stops.length - 1, color).addTo(overlay);
    });

    const bounds = overlay.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 16, animate: false });
  }, [route]);

  return (
    <MapFullscreenFrame onFullscreenChange={() => layers.current?.map.invalidateSize()}>
      <div ref={container} role="region" aria-label="Eskişehir güzergâh haritası"
        className="map-fullscreen-canvas h-[300px] w-full overflow-hidden rounded-xl border border-gray-200 bg-gray-100 md:h-[400px]" />
    </MapFullscreenFrame>
  );
}
