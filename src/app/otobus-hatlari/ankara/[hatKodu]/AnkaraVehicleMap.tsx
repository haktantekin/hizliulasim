'use client';

import 'leaflet/dist/leaflet.css';
import type { Map as LeafletMap } from 'leaflet';
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';
import { useEffect, useRef } from 'react';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';
import type { EgoStop, EgoVehicle } from '@/lib/egoBus';

const timeFormat = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });

function CompactAttribution() {
  const map = useMap();
  useEffect(() => { compactLeafletAttribution(map); }, [map]);
  return null;
}

export default function AnkaraVehicleMap({ vehicles, stops }: { vehicles: EgoVehicle[]; stops: EgoStop[] }) {
  const mapRef = useRef<LeafletMap | null>(null);
  const names = new Map(stops.map(({ code, name }) => [code, name]));

  return (
    <MapFullscreenFrame onFullscreenChange={() => mapRef.current?.invalidateSize()}>
      <MapContainer
        ref={mapRef}
        bounds={vehicles.map(({ lat, lng }) => [lat, lng])}
        boundsOptions={{ padding: [35, 35], maxZoom: 15 }}
        scrollWheelZoom={false}
        className="map-fullscreen-canvas h-[350px] w-full rounded-xl border border-gray-200 md:h-[450px]"
      >
        <CompactAttribution />
        <TileLayer url={OPENSTREETMAP_TILE_URL} attribution={OPENSTREETMAP_ATTRIBUTION} maxZoom={18} />
        {vehicles.map(({ id, lat, lng, stopCode, observedAt }) => (
          <CircleMarker key={id} center={[lat, lng]} radius={8} pathOptions={{ color: '#fff', fillColor: '#dc2626', weight: 2, fillOpacity: 1 }}>
            <Popup>
              <strong>Araç {id}</strong><br />
              {names.has(stopCode) && <>EGO’nun bildirdiği durak: {names.get(stopCode)}<br /></>}
              Son konum: {timeFormat.format(observedAt)}
            </Popup>
          </CircleMarker>
        ))}
      </MapContainer>
    </MapFullscreenFrame>
  );
}
