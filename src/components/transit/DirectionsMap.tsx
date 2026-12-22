'use client';

import dynamic from 'next/dynamic';
import MapFullscreenFrame from '../maps/MapFullscreenFrame';
import { useCallback, useEffect, useState } from 'react';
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
  accessToken?: string;
  google: boolean;
  onGoogleUnavailable: () => void;
  googleGeometry: boolean;
};

export default function DirectionsMap({ accessToken, google, onGoogleUnavailable, googleGeometry, ...view }: Props) {
  const [mapboxUnavailable, setMapboxUnavailable] = useState(false);
  const handleMapboxUnavailable = useCallback(() => setMapboxUnavailable(true), []);
  if (google) return <GoogleView {...view} onUnavailable={onGoogleUnavailable} />;
  // Never pass Google Directions results to another map, including during provider changes.
  const model = googleGeometry ? null : view.model;
  return accessToken && !mapboxUnavailable
    ? <MapboxView {...view} model={model} accessToken={accessToken} onUnavailable={handleMapboxUnavailable} />
    : <LeafletView {...view} model={model} />;
}

const empty = { guides: [], toilets: [], parking: [], restaurants: [], pharmacies: [] };
const noop = () => {};

export function SimpleDirectionsMap({model, accessToken, google, onGoogleUnavailable, googleGeometry, onPickOrigin, onGoogleReady}: {
  model: TransitMapModel | null; accessToken?: string; google: boolean; googleGeometry: boolean;
  onGoogleUnavailable: () => void; onGoogleReady?: () => void; onPickOrigin?: (coordinates: Coordinate) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [controls, setControls] = useState<TransitMapControls | null>(null);
  const unavailable = useCallback(() => setFailed(true), []);
  if (failed) return <p role="status">Harita yüklenemedi.</p>;
  return <MapFullscreenFrame className="h-full w-full overflow-hidden rounded-xl">
    <DirectionsMap {...{model, accessToken, google, onGoogleUnavailable, googleGeometry, onPickOrigin, onGoogleReady}}
      points={empty} mapInsets={EMPTY_TRANSIT_MAP_INSETS} currentPosition={null} focusPosition={null}
      onSelectDestination={noop} onOpenNearby={noop} onUnavailable={unavailable} onControlsReady={setControls} />
    {controls && <div className="absolute top-3 left-3 z-[500] grid divide-y divide-gray-200 rounded-xl bg-white text-xl text-brand-dark-blue shadow">
      <button type="button" className="size-10" aria-label="Yakınlaştır" onClick={controls.zoomIn}>+</button>
      <button type="button" className="size-10" aria-label="Uzaklaştır" onClick={controls.zoomOut}>−</button>
    </div>}
  </MapFullscreenFrame>;
}
