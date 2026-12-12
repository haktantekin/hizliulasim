'use client';

import type { Map as LeafletMap } from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';

interface PostLocationMapProps {
  latitude: number;
  longitude: number;
  title?: string;
}

export default function PostLocationMap({ latitude, longitude, title }: PostLocationMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;
    let cancelled = false;
    let started = false;
    let map: LeafletMap | undefined;
    let observer: IntersectionObserver | undefined;

    function startMap(element: HTMLDivElement) {
      if (cancelled || started) return;
      started = true;
      observer?.disconnect();

      Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([leaflet]) => {
        if (cancelled) return;
        map = leaflet.map(element, {
          scrollWheelZoom: false,
          center: [latitude, longitude],
          zoom: 17,
        });
        mapRef.current = map;
        compactLeafletAttribution(map);
        leaflet.tileLayer(OPENSTREETMAP_TILE_URL, {
          maxZoom: 19,
          attribution: OPENSTREETMAP_ATTRIBUTION,
        }).addTo(map);

        // A local pin keeps this guide independent of the global Leaflet icon settings.
        const icon = leaflet.divIcon({
          className: '',
          html: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="36" viewBox="0 0 30 36" aria-hidden="true"><path fill="#304269" stroke="white" stroke-width="2" d="M15 34C13 32 2 22 2 14a13 13 0 0 1 26 0c0 8-11 18-13 20Z"/><circle cx="15" cy="14" r="5" fill="white"/></svg>',
          iconSize: [30, 36],
          iconAnchor: [15, 35],
          popupAnchor: [0, -35],
        });
        const marker = leaflet.marker([latitude, longitude], { icon, title }).addTo(map);
        if (title) {
          const label = document.createElement('span');
          label.textContent = title;
          marker.bindPopup(label);
          marker.getElement()?.setAttribute('aria-label', title);
        }
        setUnavailable(false);
      }).catch(() => {
        if (cancelled) return;
        map?.remove();
        map = undefined;
        mapRef.current = null;
        setUnavailable(true);
      });
    }

    if (typeof IntersectionObserver === 'undefined') {
      startMap(container);
    } else {
      observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) startMap(container);
      }, { rootMargin: '400px 0px' });
      observer.observe(container);
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      map?.remove();
      mapRef.current = null;
    };
  }, [latitude, longitude, title]);

  return (
    <div className="mb-6">
      <MapFullscreenFrame onFullscreenChange={() => mapRef.current?.invalidateSize()}>
        <div
          ref={mapContainerRef}
          role="region"
          aria-label={title ? `${title} konum haritası` : 'Konum haritası'}
          className="map-fullscreen-canvas h-[300px] w-full overflow-hidden rounded-lg border border-gray-200 bg-gray-100 shadow-md md:h-[400px]"
        />
        {unavailable && (
          <p role="status" className="absolute inset-0 grid place-items-center text-sm text-gray-600">
            Harita yüklenemedi.
          </p>
        )}
      </MapFullscreenFrame>
    </div>
  );
}
