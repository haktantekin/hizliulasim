'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import type { EshotBusDetail } from '@/lib/eshotBus';
import type { EshotVehicle } from '@/lib/eshotLive';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';

type Direction = EshotBusDetail['directions'][number];
type Props = { directions: readonly Direction[]; vehicles?: readonly EshotVehicle[]; stale?: boolean };
type Layers = { map: L.Map; routes: L.FeatureGroup; fleet: L.FeatureGroup; fleetFitted: boolean };
const NO_VEHICLES: readonly EshotVehicle[] = [];
const ROUTE_COLORS = ['#304269', '#087b71'];

function popup(title: string, detail?: string) {
  const content = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = title;
  content.append(name);
  if (detail) {
    const text = document.createElement('div');
    text.textContent = detail;
    content.append(text);
  }
  return content;
}

export default function IzmirBusMap({ directions, vehicles = NO_VEHICLES, stale = false }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const layers = useRef<Layers | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const map = L.map(container.current, { scrollWheelZoom: false }).setView([38.42, 27.14], 11);
    compactLeafletAttribution(map);
    L.tileLayer(OPENSTREETMAP_TILE_URL, { maxZoom: 18, attribution: OPENSTREETMAP_ATTRIBUTION }).addTo(map);
    layers.current = { map, routes: L.featureGroup().addTo(map), fleet: L.featureGroup().addTo(map), fleetFitted: false };

    return () => {
      layers.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    if (!layers.current) return;
    const { map, routes } = layers.current;
    routes.clearLayers();

    directions.forEach(({ shape, stops }, index) => {
      const color = ROUTE_COLORS[index % ROUTE_COLORS.length];
      const geometry: L.LatLngTuple[] = shape.map(([longitude, latitude]) => [latitude, longitude]);
      const stopPoints: L.LatLngTuple[] = stops.map(({ latitude, longitude }) => [latitude, longitude]);
      const hasShape = geometry.length > 1;
      const path = hasShape ? geometry : stopPoints;
      if (path.length > 1) {
        L.polyline(path, { color, weight: 5, opacity: 0.85, dashArray: hasShape ? undefined : '7 7' }).addTo(routes);
      }
      stops.forEach(({ code, name, order }, stopIndex) => {
        const terminal = stopIndex === 0 || stopIndex === stops.length - 1;
        L.circleMarker(stopPoints[stopIndex], {
          radius: terminal ? 6 : 4,
          color,
          fillColor: 'white',
          fillOpacity: 1,
          weight: 2,
        }).bindPopup(popup(name, `${order}. durak · ${code}`)).addTo(routes);
      });
    });

    const bounds = routes.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 16 });
  }, [directions]);

  useEffect(() => {
    if (!layers.current) return;
    const state = layers.current;
    state.fleet.clearLayers();
    for (const vehicle of vehicles) {
      L.circleMarker([vehicle.lat, vehicle.lng], {
        radius: 8,
        color: 'white',
        weight: 2,
        fillColor: stale ? '#6b7280' : '#f97316',
        fillOpacity: 1,
      }).bindPopup(popup(`ESHOT aracı ${vehicle.id}`, stale ? 'Son alınan konum' : undefined)).addTo(state.fleet);
    }
    const bounds = state.fleet.getBounds();
    if (!state.fleetFitted && bounds.isValid()) {
      state.fleetFitted = true;
      state.map.fitBounds(state.routes.getBounds().isValid() ? bounds.extend(state.routes.getBounds()) : bounds, {
        padding: [28, 28],
        maxZoom: 16,
      });
    }
  }, [vehicles, stale]);

  return (
    <MapFullscreenFrame onFullscreenChange={() => layers.current?.map.invalidateSize()}>
      <div ref={container} role="region" aria-label={vehicles.length > 0 ? 'Canlı ESHOT araç haritası' : 'ESHOT güzergâh haritası'}
        className="map-fullscreen-canvas h-72 w-full overflow-hidden rounded-xl border border-gray-200 bg-gray-100 md:h-96" />
    </MapFullscreenFrame>
  );
}
