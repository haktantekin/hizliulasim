'use client';

import { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap, Marker } from 'leaflet';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import {
  createTransitPointPin,
  TRANSIT_EXPLORE_CENTER,
  TRANSIT_POINT_PIN_SIZE,
} from '@/components/transit/transit-explore-map';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';
import type { Coordinate } from '@/lib/transit/contracts';
import { formatDutyPharmacyHours, hasDutyPharmacyCoordinates, type DutyPharmacy } from '@/lib/transit/duty-pharmacies';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';
import { buildTransitPlannerDestinationUrl } from '@/lib/transit/share-url';

type Leaflet = typeof import('leaflet');
type MapState = { leaflet: Leaflet; map: LeafletMap };
type MappedPharmacy = DutyPharmacy & { latitude: number; longitude: number };

type Props = {
  pharmacies: readonly DutyPharmacy[];
  position: Coordinate | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
};

function createPopup(pharmacy: MappedPharmacy) {
  const { name, latitude, longitude } = pharmacy;
  const popup = document.createElement('div');
  popup.className = 'grid min-w-36 max-w-60 gap-1 text-sm text-gray-800';
  const title = document.createElement('strong');
  title.textContent = name;
  popup.append(title);

  for (const detail of [
    `${pharmacy.district}, ${pharmacy.province}`,
    pharmacy.address,
    formatDutyPharmacyHours(pharmacy.opensAt, pharmacy.closesAt),
    pharmacy.phone,
  ]) {
    if (!detail) continue;
    const line = document.createElement('span');
    line.className = 'text-xs';
    line.textContent = detail;
    popup.append(line);
  }

  if (coordinatesInRouteSearchArea(latitude, longitude)) {
    const directions = document.createElement('a');
    directions.href = buildTransitPlannerDestinationUrl({ name, latitude, longitude });
    directions.textContent = 'Yol Tarifi Al';
    directions.className = 'inline-flex min-h-10 items-center font-semibold underline underline-offset-2';
    popup.append(directions);
  }

  return popup;
}

export default function DutyPharmacyMap({ pharmacies, position, selectedId, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const selectRef = useRef(onSelect);
  const [state, setState] = useState<MapState | 'error' | null>(null);

  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let map: LeafletMap | undefined;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([leaflet]) => {
      if (cancelled) return;
      map = leaflet.map(container, { scrollWheelZoom: false }).setView(TRANSIT_EXPLORE_CENTER, 10);
      mapRef.current = map;
      compactLeafletAttribution(map);
      leaflet.tileLayer(OPENSTREETMAP_TILE_URL, {
        maxZoom: 19,
        className: 'saturate-[0.15] contrast-[0.78] brightness-[1.12]',
        attribution: OPENSTREETMAP_ATTRIBUTION,
      }).addTo(map);
      setState({ leaflet, map });
    }).catch(() => {
      if (!cancelled) setState('error');
    });

    return () => {
      cancelled = true;
      if (mapRef.current === map) mapRef.current = null;
      map?.remove();
    };
  }, []);

  useEffect(() => {
    if (!state || state === 'error' || mapRef.current !== state.map) return;
    const { leaflet, map } = state;
    const group = leaflet.featureGroup();
    const markers = new Map<string, Marker>();
    const { width, height } = TRANSIT_POINT_PIN_SIZE;

    for (const pharmacy of pharmacies.filter(hasDutyPharmacyCoordinates)) {
      const { id, name, latitude, longitude } = pharmacy;
      const pin = createTransitPointPin('pharmacies')?.pin ?? document.createElement('span');
      pin.className = pin instanceof HTMLCanvasElement
        ? 'pointer-events-none size-full'
        : 'pointer-events-none grid size-full place-items-center rounded-full border-2 border-white bg-red-700 font-bold text-white';
      if (!(pin instanceof HTMLCanvasElement)) pin.textContent = '+';
      pin.setAttribute('aria-hidden', 'true');

      const marker = leaflet.marker([latitude, longitude], {
        title: name,
        alt: name,
        icon: leaflet.divIcon({
          html: pin,
          className: 'transit-pharmacy-pin rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue',
          iconSize: [width, height],
          iconAnchor: [width / 2, height],
          popupAnchor: [0, -height],
        }),
        riseOnHover: true,
      }).bindPopup(createPopup(pharmacy));

      marker.on('add', () => marker.getElement()?.setAttribute('aria-label', name));
      marker.on('click', () => selectRef.current(id));
      marker.addTo(group);
      markers.set(id, marker);
    }

    markersRef.current = markers;
    group.addTo(map);
    return () => {
      if (markersRef.current === markers) markersRef.current = new Map();
      group.remove();
    };
  }, [state, pharmacies]);

  useEffect(() => {
    if (!state || state === 'error' || mapRef.current !== state.map || !position) return;
    const location = state.leaflet.circleMarker(position, {
      radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1,
    }).bindTooltip('Konumunuz').addTo(state.map);
    return () => { location.remove(); };
  }, [state, position]);

  useEffect(() => {
    if (!state || state === 'error' || mapRef.current !== state.map) return;
    const { leaflet, map } = state;
    const selected = selectedId ? markersRef.current.get(selectedId) : undefined;
    if (selected) {
      map.setView(selected.getLatLng(), Math.max(map.getZoom(), 15), { animate: false });
      selected.openPopup();
    } else if (position) {
      map.setView(position, 13, { animate: false });
    } else {
      const bounds = leaflet.latLngBounds([...markersRef.current.values()].map((marker) => marker.getLatLng()));
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15, animate: false });
      else map.setView(TRANSIT_EXPLORE_CENTER, 10, { animate: false });
    }
  }, [state, pharmacies, position, selectedId]);

  return (
    <MapFullscreenFrame className="h-full overflow-hidden rounded-xl border border-gray-200 bg-gray-100"
      onFullscreenChange={() => mapRef.current?.invalidateSize({ pan: false })}>
      <div ref={containerRef} role="region" aria-label="Nöbetçi eczane haritası"
        className="map-fullscreen-canvas h-full bg-[#f4f6f7]" />
      {(!state || state === 'error') && (
        <p role="status" className="absolute inset-0 z-[500] grid place-items-center bg-gray-100 px-4 text-center text-sm text-gray-600">
          {state === 'error' ? 'Harita yüklenemedi. Eczaneleri listeden inceleyebilirsin.' : 'Harita yükleniyor…'}
        </p>
      )}
    </MapFullscreenFrame>
  );
}
