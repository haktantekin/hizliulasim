'use client';

import dynamic from 'next/dynamic';
import MapFullscreenFrame from '../maps/MapFullscreenFrame';
import { useParkingLayer } from './useParkingLayer';
import { LibraryBig, ShoppingBasket, CarTaxiFront, Wheat, Wifi, Package, Banknote, Fuel, SquareParking, Stethoscope } from 'lucide-react';
import { useDirectoryLayers } from './useDirectoryLayers';
import { useFuelLayer } from './useFuelLayer';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supportsTransitWebGL } from '@/lib/maps/webgl';
import { EMPTY_TRANSIT_MAP_INSETS, type TransitExploreMapViewProps, type TransitMapControls } from './transit-explore-map';
import type { TransitMapModel } from '@/lib/transit/map-model';
import type { Coordinate } from '@/lib/transit/contracts';

function LoadingMap() {
  return <p role="status" className="grid h-full place-items-center text-sm text-gray-600">Harita yükleniyor…</p>;
}

function UnavailableMap({ onUnavailable }: Pick<TransitExploreMapViewProps, 'onUnavailable'>) {
  useEffect(onUnavailable, [onUnavailable]);
  return null;
}

const MapboxView = dynamic<TransitExploreMapViewProps & { accessToken: string }>(
  async () => {
    if (!supportsTransitWebGL()) return UnavailableMap;
    return import('./TransitMapboxView').then(({ default: View }) => View).catch(() => UnavailableMap);
  },
  { ssr: false, loading: LoadingMap },
);
const LeafletView = dynamic(
  () => import('./TransitLeafletView').catch(() => ({ default: UnavailableMap })),
  { ssr: false, loading: LoadingMap },
);

const GoogleView = dynamic(
  () => import('./TransitGoogleView').catch(() => ({default: UnavailableMap})),
  { ssr: false, loading: LoadingMap },
);

type Props = TransitExploreMapViewProps & {
  service?: import('./google-service-engine').GoogleLine;
  accessToken?: string;
  google: boolean;
  onGoogleUnavailable: () => void;
  googleGeometry: boolean;
};

export default function DirectionsMap({ accessToken, google, service, onGoogleUnavailable, googleGeometry, ...view }: Props) {
  const [mapboxUnavailable, setMapboxUnavailable] = useState(false);
  const handleMapboxUnavailable = useCallback(() => setMapboxUnavailable(true), []);
  if (google) return <GoogleView {...view} service={service} onUnavailable={onGoogleUnavailable} />;
  // Never pass Google Directions results to another map, including during provider changes.
  const model = googleGeometry ? null : view.model;
  return accessToken && !mapboxUnavailable
    ? <MapboxView {...view} model={model} accessToken={accessToken} onUnavailable={handleMapboxUnavailable} />
    : <LeafletView {...view} model={model} />;
}

const empty = { guides: [], toilets: [], parking: [], restaurants: [], pharmacies: [], cafes: [], work: [] };
const noop = () => {};

export function SimpleDirectionsMap({model, accessToken, google, onGoogleUnavailable, googleGeometry, onPickOrigin, onGoogleReady}: {
  model: TransitMapModel | null; accessToken?: string; google: boolean; googleGeometry: boolean;
  onGoogleUnavailable: () => void; onGoogleReady?: () => void; onPickOrigin?: (coordinates: Coordinate) => void;
}) {
  const fuel = useFuelLayer();
  const { atms, clinics, cargo, wifi, bread, taxi, market, library } = useDirectoryLayers();
  const parking = useParkingLayer(false, true);
  const points = useMemo(() => ({
    ...empty, fuel: fuel.points, parking: parking.points, library: library.points, market: market.points, taxi: taxi.points, bread: bread.points, wifi: wifi.points, cargo: cargo.points, atms: atms.points, clinics: clinics.points,
  }), [fuel.points, parking.points, library.points, market.points, taxi.points, bread.points, wifi.points, cargo.points, atms.points, clinics.points]);
  const [failed, setFailed] = useState(false);
  const [controls, setControls] = useState<TransitMapControls | null>(null);
  const unavailable = useCallback(() => setFailed(true), []);
  if (failed) return <p role="status">Harita yüklenemedi.</p>;
  return <MapFullscreenFrame className="h-full w-full overflow-hidden rounded-xl">
    <DirectionsMap {...{model, accessToken, google, onGoogleUnavailable, googleGeometry, onPickOrigin, onGoogleReady}}
      points={points} mapInsets={EMPTY_TRANSIT_MAP_INSETS} currentPosition={null} focusPosition={null}
      onSelectDestination={noop} onOpenNearby={noop} onUnavailable={unavailable} onControlsReady={setControls} />
    {controls && <div className="absolute top-3 left-1/2 z-[500] flex w-max max-w-[calc(100%-7rem)] -translate-x-1/2 flex-wrap justify-center gap-1">
      {[
        { layer: fuel, Icon: Fuel, color: 'text-orange-700', short: 'Benzin' },
        { layer: parking, Icon: SquareParking, color: 'text-blue-700', short: 'Otopark' },
        { layer: cargo, Icon: Package, color: 'text-violet-700', short: 'Kargo' },
        { layer: wifi, Icon: Wifi, color: 'text-cyan-700', short: 'Wi-Fi' },
        { layer: bread, Icon: Wheat, color: 'text-amber-700', short: 'Ekmek' },
        { layer: taxi, Icon: CarTaxiFront, color: 'text-yellow-700', short: 'Taksi' },
        { layer: market, Icon: ShoppingBasket, color: 'text-lime-700', short: 'Pazar' },
        { layer: library, Icon: LibraryBig, color: 'text-indigo-700', short: 'Kütüphane' },
        { layer: atms, Icon: Banknote, color: 'text-emerald-700', short: 'ATM' },
        { layer: clinics, Icon: Stethoscope, color: 'text-sky-700', short: 'ASM' },
      ].map(({ layer, Icon, color, short }) => {
        return <button key={layer.layer} type="button" aria-pressed={layer.enabled} aria-label={layer.label} title={layer.label}
          onClick={layer.enabled && layer.status === 'error' ? layer.retry : layer.toggle}
          className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-white px-2 text-xs font-semibold text-brand-dark-blue shadow aria-pressed:bg-blue-50 aria-pressed:ring-2 aria-pressed:ring-brand-soft-blue">
          <Icon aria-hidden className={'size-4 ' + color} />
          <span className="hidden sm:inline">{layer.label}</span>
          <span className="sm:hidden">{short}</span>
          {layer.enabled && layer.status === 'loading' && <span role="status">…</span>}
          {layer.enabled && layer.status === 'error' && <span role="status">Tekrar dene</span>}
        </button>;
      })}
    </div>}
    {controls && <div className="absolute top-3 left-3 z-[500] grid divide-y divide-gray-200 rounded-xl bg-white text-xl text-brand-dark-blue shadow">
      <button type="button" className="size-10" aria-label="Yakınlaştır" onClick={controls.zoomIn}>+</button>
      <button type="button" className="size-10" aria-label="Uzaklaştır" onClick={controls.zoomOut}>−</button>
    </div>}
  </MapFullscreenFrame>;
}
