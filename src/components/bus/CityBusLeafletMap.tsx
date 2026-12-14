'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import type { EshotDirection } from '@/lib/eshotBus';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';

type Path = readonly (readonly [longitude: number, latitude: number])[];

function stopPopup(name: string, code: string, order: number) {
  const content = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = name;
  const detail = document.createElement('div');
  detail.textContent = `${order}. durak · ${code}`;
  content.append(title, detail);
  return content;
}

export default function CityBusLeafletMap({ label, center, paths, stops, color }: {
  label: string;
  center: L.LatLngTuple;
  paths: readonly Path[];
  stops: readonly EshotDirection['stops'][number][];
  color: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const layers = useRef<{ map: L.Map; route: L.FeatureGroup } | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const map = L.map(container.current, { scrollWheelZoom: false }).setView(center, 11);
    compactLeafletAttribution(map);
    L.tileLayer(OPENSTREETMAP_TILE_URL, { maxZoom: 18, attribution: OPENSTREETMAP_ATTRIBUTION }).addTo(map);
    layers.current = { map, route: L.featureGroup().addTo(map) };

    return () => {
      layers.current = null;
      map.remove();
    };
  }, [center]);

  useEffect(() => {
    if (!layers.current) return;
    const { map, route } = layers.current;
    route.clearLayers();

    for (const path of paths) {
      if (path.length < 2) continue;
      const points: L.LatLngTuple[] = path.map(([longitude, latitude]) => [latitude, longitude]);
      L.polyline(points, { color, weight: 5, opacity: 0.85 }).addTo(route);
    }

    stops.forEach(({ code, name, order, latitude, longitude }, index) => {
      const terminal = index === 0 || index === stops.length - 1;
      const size = terminal ? 14 : 10;
      const pin = document.createElement('span');
      pin.className = 'block size-full rounded-full border-2 bg-white shadow-sm';
      pin.style.borderColor = color;
      const label = `${order}. durak ${name}`;
      const marker = L.marker([latitude, longitude], {
        title: label,
        icon: L.divIcon({ html: pin, className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
      }).bindPopup(stopPopup(name, code, order)).addTo(route);
      marker.getElement()?.setAttribute('aria-label', label);
    });

    const bounds = route.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 16 });
  }, [center, color, paths, stops]);

  return (
    <MapFullscreenFrame onFullscreenChange={() => layers.current?.map.invalidateSize()}>
      <div ref={container} role="region" aria-label={label}
        className="map-fullscreen-canvas h-72 w-full overflow-hidden rounded-xl border border-gray-200 bg-gray-100 md:h-96" />
    </MapFullscreenFrame>
  );
}
