'use client';

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import MapFullscreenFrame from './MapFullscreenFrame';
import {
  compactLeafletAttribution,
  OPENSTREETMAP_ATTRIBUTION,
  OPENSTREETMAP_TILE_URL,
} from '@/lib/maps/leafletAttribution';
import type { TransitMapProps } from './TransitMap';

export default function TransitLeaflet({ label, points, paths, focus }: TransitMapProps) {
  const root = useRef<HTMLDivElement>(null);
  const ref = useRef<L.Map | null>(null);
  useEffect(() => {
    const map = L.map(root.current!, { scrollWheelZoom: false });
    ref.current = map;
    compactLeafletAttribution(map);
    L.tileLayer(OPENSTREETMAP_TILE_URL, { maxZoom: 18, attribution: OPENSTREETMAP_ATTRIBUTION }).addTo(map);
    return () => {
      map.remove();
      ref.current = null;
    };
  }, []);
  useEffect(() => {
    const map = ref.current!;
    const layer = L.featureGroup().addTo(map);
    const bounds = L.latLngBounds([]);
    for (const path of paths ?? []) {
      const line = L.polyline(
        path.map(([lng, lat]) => [lat, lng] as L.LatLngTuple),
        { color: '#155a9c', weight: 4 },
      ).addTo(layer);
      bounds.extend(line.getBounds());
    }
    for (const point of points) {
      const name = document.createElement('strong');
      name.textContent = point.name;
      const popup = document.createElement('div');
      popup.append(name);
      if (point.detail) popup.append(document.createElement('br'), point.detail);
      const selected = focus === point;
      const marker = L.circleMarker([point.lat, point.lng], {
        radius: selected ? 10 : 6,
        color: '#fff',
        weight: 2,
        fillColor: selected ? '#c2410c' : '#006b77',
        fillOpacity: 1,
      })
        .bindPopup(popup)
        .addTo(layer);
      if (!paths?.length) bounds.extend(marker.getLatLng());
      if (selected) marker.bringToFront();
    }
    if (focus) map.setView([focus.lat, focus.lng], 16);
    else if (bounds.isValid()) map.fitBounds(bounds, { padding: [26, 26], maxZoom: 16 });
    return () => {
      layer.remove();
    };
  }, [points, paths, focus]);
  return (
    <MapFullscreenFrame onFullscreenChange={() => ref.current?.invalidateSize()}>
      <div
        ref={root}
        role="region"
        aria-label={label}
        className="map-fullscreen-canvas h-72 w-full overflow-hidden rounded-xl border border-gray-200 bg-gray-100 md:h-96"
      />
    </MapFullscreenFrame>
  );
}
