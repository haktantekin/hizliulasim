'use client';

import { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap, LatLngTuple } from 'leaflet';
import Supercluster from 'supercluster';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';
import { placeRoute, roadUrl } from '@/lib/maps/road-url';
import { pharmacySources, type DutyPharmacy } from '@/lib/transit/duty-pharmacies';
type DirectoryPoint = {
  pinSource?: DutyPharmacy['pinSource'];
  category?: string;
  id: string; name: string; latitude: number; longitude: number; province: string; district: string;
  address: string; hours: string; canRoute?: boolean; kind?: string; fee?: string; access?: string; phone?: string | null; alternatePhone?: string;
};
import type { Coordinate } from '@/lib/transit/contracts';

type Props = {
  category: 'parking' | 'fuel' | 'pharmacy' | 'clinic' | 'atm' | 'cargo' | 'wifi' | 'bread' | 'taxi' | 'market' | 'library' | 'cafes' | 'work';
  points: DirectoryPoint[];
  position: Coordinate | null;
  selected?: DirectoryPoint;
  onSelect: (id: string | null) => void;
};
type MapState = { leaflet: typeof import('leaflet'); map: LeafletMap };

function venuePin(kind?: string) {
  const [color, path] = kind === 'cafe'
    ? ['bg-amber-800', 'M3 8h14v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z M17 8h2a3 3 0 1 1 0 6h-2 M2 21h17 M6 3v2m4-2v2m4-2v2']
    : kind === 'library'
      ? ['bg-indigo-700', 'M3 4h4v16H3z M10 4h3v16h-3z M15 5l3-1 4 15-3 1z']
      : ['bg-teal-700', 'M4 5h16v11H4z M4 16l-2 3h20l-2-3'];
  const icon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' + path + '"/></svg>';
  return { color, icon };
}

function popup(s: DirectoryPoint, category: Props['category']) {
  const pharmacy = category === 'pharmacy';
  const box = document.createElement('div');
  box.className = 'grid min-w-36 max-w-60 gap-1 text-xs text-gray-800';
  for (const text of [s.name, s.district + ' / ' + s.province, s.address, [s.kind,s.fee,s.access].filter(Boolean).join(' · '), s.hours === '24/7' ? '24 saat açık' : s.hours]) {
    if (!text) continue;
    const line = document.createElement(box.childElementCount ? 'span' : 'strong');
    line.textContent = text;
    box.append(line);
  }
  for (const number of [s.phone, s.alternatePhone]) {
    if (!number) continue;
    const phone = document.createElement('a');
    phone.textContent = number;
    phone.href = 'tel:' + number.replace(/[^0-9+]/g, '');
    box.append(phone);
  }
  for (const source of pharmacy ? pharmacySources(s) : []) {
    const credit = document.createElement('a');
    credit.href = source.url;
    credit.textContent = source.label;
    box.append(credit);
  }
  if (s.canRoute === false) return box;
  const link = document.createElement('a');
  link.href = category !== 'parking' && category !== 'fuel' ? placeRoute(s) : roadUrl(s.latitude, s.longitude, s.name, 'driving');
  link.textContent = 'Yol Tarifi Al';
  link.className = 'inline-flex min-h-10 items-center font-semibold underline';
  box.append(link);
  return box;
}

const pump = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M2 22h14M4 22V4a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v18M4 10h10m0 3h1a2 2 0 0 1 2 2v3a2 2 0 0 0 4 0V8l-4-4M19 6v3h2"/></svg>';

export default function DirectoryMap({ category, points, position, selected, onSelect }: Props) {
  const pharmacy = category === 'pharmacy';
  const parking = category === 'parking';
  const clinic = category === 'clinic';
  const bread = category === 'bread';
  const taxi = category === 'taxi';
  const market = category === 'market';
  const library = category === 'library';
  const workplaces = category === 'cafes' || category === 'work';
  const wifi = category === 'wifi';
  const cargo = category === 'cargo';
  const atm = category === 'atm';
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<MapState | 'error' | null>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let map: LeafletMap | undefined;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([leaflet]) => {
      if (cancelled) return;
      map = leaflet.map(element, { scrollWheelZoom: false, zoomSnap: 0.25 }).setView([39, 35], 5);
      compactLeafletAttribution(map);
      leaflet.tileLayer(OPENSTREETMAP_TILE_URL, {
        maxZoom: 19, attribution: OPENSTREETMAP_ATTRIBUTION,
        className: 'saturate-[0.15] contrast-[0.78] brightness-[1.12]',
      }).addTo(map);
      setState({ map, leaflet });
    }).catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; map?.remove(); };
  }, []);

  useEffect(() => {
    if (!state || state === 'error') return;
    const { map, leaflet } = state;
    const index = new Supercluster<DirectoryPoint>({ radius: 38, extent: 256, maxZoom: 16 });
    index.load(points.map(s => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [s.longitude, s.latitude] }, properties: s,
    })));
    const group = leaflet.layerGroup().addTo(map);
    const user = position ? leaflet.circleMarker([position[0], position[1]], {
      radius: 8, color: '#fff', fillColor: '#2563eb', fillOpacity: 1, weight: 3,
    }).bindTooltip('Konumun').addTo(map) : null;

    function draw() {
      group.clearLayers();
      const box = map.getBounds().pad(0.12);
      const features = index.getClusters([box.getWest(),box.getSouth(),box.getEast(),box.getNorth()], Math.floor(map.getZoom()));
      for (const { geometry, properties: p } of features) {
        const point: LatLngTuple = [geometry.coordinates[1], geometry.coordinates[0]];
        const cluster = 'cluster_id' in p;
        const venue = workplaces && !cluster ? venuePin(p.category) : null;
        const size = cluster ? 40 : 30;
        const icon = leaflet.divIcon({
          className: 'rounded-full border-2 border-white text-xs font-bold text-white shadow-md ' + (cluster ? 'bg-brand-dark-blue' : venue ? venue.color : library ? 'bg-indigo-700' : market ? 'bg-lime-700' : taxi ? 'bg-yellow-700' : bread ? 'bg-amber-700' : wifi ? 'bg-cyan-700' : cargo ? 'bg-violet-700' : atm ? 'bg-emerald-700' : clinic ? (p.canRoute ? 'bg-teal-700' : 'bg-amber-700') : pharmacy ? 'bg-red-700' : parking ? 'bg-blue-700' : 'bg-orange-600'),
          iconSize: [size, size], html: '<span class="grid h-full w-full place-items-center">' + (cluster ? String(p.point_count) : venue ? venue.icon : library ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 4h4v16H3zM9 4h4v16H9zM15 5l4-1 3 15-4 1zM3 8h4M9 8h4"/></svg>' : market ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 10h18l-2 10H5zM7 10l4-7M17 10l-4-7M9 14v3M15 14v3"/></svg>' : taxi ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 12l2-5h12l2 5v6H4zM4 12h16M7 15h1M16 15h1M6 18v2M18 18v2M10 7V4h4v3"/></svg>' : bread ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 21V6M12 8Q7 5 12 2Q17 5 12 8ZM12 13Q5 13 5 7Q12 7 12 13ZM12 13Q19 13 19 7Q12 7 12 13ZM12 19Q5 19 5 13Q12 13 12 19ZM12 19Q19 19 19 13Q12 13 12 19Z"/></svg>' : wifi ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 8Q12 0 22 8M5 12Q12 6 19 12M8 16Q12 12 16 16M12 20h.01"/></svg>' : cargo ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M8 5l9 5"/></svg>' : atm ? '₺' : clinic || pharmacy ? '✚' : parking ? 'P' : pump) + '</span>',
        });
        const marker = leaflet.marker(point, { icon, title: cluster ? p.point_count + (workplaces ? ' mekan, yakınlaştır' : library ? ' kütüphane, yakınlaştır' : market ? ' semt pazarı, yakınlaştır' : taxi ? ' taksi durağı, yakınlaştır' : bread ? ' Halk Ekmek büfesi, yakınlaştır' : wifi ? ' Wi-Fi noktası, yakınlaştır' : cargo ? ' kargo noktası, yakınlaştır' : atm ? ' ATM, yakınlaştır' : clinic ? ' sağlık ocağı, yakınlaştır' : pharmacy ? ' eczane, yakınlaştır' : parking ? ' otopark, yakınlaştır' : ' istasyon, yakınlaştır') : p.name }).addTo(group);
        marker.on('click', () => {
          if (cluster) map.setView(point, index.getClusterExpansionZoom(p.cluster_id));
          else onSelect(p.id);
        });
      }
    }
    const bounds = leaflet.latLngBounds(points.map(s => [s.latitude, s.longitude] as LatLngTuple));
    if (position && points[0]) {
      const closest = points[0];
      map.fitBounds([[position[0], position[1]], [closest.latitude, closest.longitude]], { padding: [42,42], maxZoom: 15, animate: false });
    } else {
      map.fitBounds(bounds, { padding: [20,20], maxZoom: 15, animate: false });
    }
    draw();
    map.on('moveend', draw);
    return () => {
      map.off('moveend', draw);
      group.remove();
      user?.remove();
    };
  }, [state, points, position, onSelect, parking, pharmacy, clinic, atm, cargo, wifi, bread, taxi, market, library, workplaces]);

  useEffect(() => {
    if (!state || state === 'error' || !selected) return;
    const { map, leaflet } = state;
    const point: LatLngTuple = [selected.latitude, selected.longitude];
    map.setView(point, Math.max(map.getZoom(), 17), { animate: false });
    const info = leaflet.popup({ offset: [0,-14], maxWidth: 176, autoPanPaddingTopLeft: [8,56] }).setLatLng(point).setContent(popup(selected, category)).openOn(map);
    const clear = () => onSelect(null);
    info.on('remove', clear);
    return () => { info.off('remove', clear); info.remove(); };
  }, [state, selected, onSelect, category]);

  return (
    <MapFullscreenFrame className="h-full overflow-hidden rounded-xl border border-gray-200 bg-gray-100"
      onFullscreenChange={() => { if (state && state !== 'error') state.map.invalidateSize({ pan: false }); }}>
      <div ref={container} role="region" aria-label={workplaces ? (category === 'cafes' ? 'Kafeler haritası' : 'Çalışılabilecek mekanlar haritası') : library ? 'Kütüphaneler haritası' : market ? 'Semt pazarları haritası' : taxi ? 'Taksi durakları haritası' : bread ? 'Halk Ekmek büfeleri haritası' : wifi ? 'Ücretsiz Wi-Fi noktaları haritası' : cargo ? 'Kargo ve teslimat noktaları haritası' : atm ? 'ATM haritası' : clinic ? 'Sağlık ocakları haritası' : pharmacy ? 'Nöbetçi eczane haritası' : parking ? 'Otopark haritası' : 'Benzin istasyonları haritası'} className="map-fullscreen-canvas h-full bg-[#f4f6f7]" />
      {(!state || state === 'error') && <p role="status" className="absolute inset-0 z-[500] grid place-items-center bg-gray-100 px-4 text-center text-sm text-gray-600">
        {state === 'error' ? 'Harita yüklenemedi. Kayıtları listeden inceleyebilirsin.' : 'Harita yükleniyor…'}
      </p>}
    </MapFullscreenFrame>
  );
}
