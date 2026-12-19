'use client';

import { useEffect, useRef, useState } from 'react';
import type { LayerGroup, Map as LeafletMap } from 'leaflet';

import type { MinibusRoutePoint } from '@/lib/minibusData';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';

export default function MinibusRouteMap({
  points,
  sections,
  directionLabel,
  color,
}: { color: string } & (
  | { points: MinibusRoutePoint[]; directionLabel: string; sections?: never }
  | { sections: MinibusRoutePoint[][]; points?: never; directionLabel?: never }
)) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<typeof import('leaflet') | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    if ('_leaflet_id' in container) {
      (container as HTMLDivElement & { _leaflet_id?: number | null })._leaflet_id = null;
      container.innerHTML = '';
    }

    let cancelled = false;
    import('leaflet').then((leaflet) => {
      if (cancelled || mapRef.current || !containerRef.current) return;

      if (!document.getElementById('leaflet-css')) {
        const link = document.createElement('link');
        link.id = 'leaflet-css';
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }

      const map = leaflet.map(containerRef.current, {
        scrollWheelZoom: false,
        zoomControl: true,
      });
      compactLeafletAttribution(map);
      leaflet.tileLayer(OPENSTREETMAP_TILE_URL, {
        maxZoom: 18,
        attribution: OPENSTREETMAP_ATTRIBUTION,
      }).addTo(map);

      leafletRef.current = leaflet;
      mapRef.current = map;
      setIsLoaded(true);
    });

    return () => {
      cancelled = true;
      layerRef.current?.remove();
      layerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      setIsLoaded(false);
    };
  }, []);

  useEffect(() => {
    const leaflet = leafletRef.current;
    const map = mapRef.current;
    if (!leaflet || !map || !isLoaded) return;
    const paths = (sections ?? [points]).map(path => path.map(({ lat, lng }) => [lat, lng] as [number, number]));
    const coordinates = paths.flat();
    if (!coordinates.length) return;

    layerRef.current?.remove();
    const group = leaflet.layerGroup();

    leaflet.polyline(paths, {
      color,
      weight: 5,
      opacity: 0.82,
      lineJoin: 'round',
    }).addTo(group);

    const endpoints = points ? [
      { point: points[0], label: `${directionLabel} başlangıcı`, filled: true },
      { point: points.at(-1), label: `${directionLabel} bitişi`, filled: false },
    ] : [];
    for (const endpoint of endpoints) {
      if (!endpoint.point) continue;
      leaflet.circleMarker([endpoint.point.lat, endpoint.point.lng], {
        radius: 8,
        color,
        weight: 3,
        fillColor: endpoint.filled ? color : '#ffffff',
        fillOpacity: 1,
      }).bindTooltip(endpoint.label).addTo(group);
    }

    group.addTo(map);
    layerRef.current = group;
    if (coordinates.length === 1) {
      map.setView(coordinates[0], 15);
    } else {
      map.fitBounds(leaflet.latLngBounds(coordinates), { padding: [28, 28] });
    }
    requestAnimationFrame(() => map.invalidateSize());
  }, [color, directionLabel, isLoaded, points, sections]);

  return (
    <MapFullscreenFrame onFullscreenChange={() => mapRef.current?.invalidateSize()}>
      <div
        ref={containerRef}
        role="img"
        aria-label={directionLabel ? `${directionLabel} minibüs güzergâh haritası` : 'Minibüs güzergâh haritası'}
        className="map-fullscreen-canvas h-[340px] w-full overflow-hidden rounded-xl border border-gray-200 md:h-[440px]"
        style={{ background: isLoaded ? 'transparent' : '#f3f4f6' }}
      />
    </MapFullscreenFrame>
  );
}
