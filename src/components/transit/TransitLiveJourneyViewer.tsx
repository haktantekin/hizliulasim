'use client';

import { LocateFixed, Navigation } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Circle, Map as LeafletMap, Marker } from 'leaflet';
import MapFullscreenFrame from '@/components/maps/MapFullscreenFrame';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';
import type { Coordinate } from '@/lib/transit/contracts';
import {
  isLiveJourneyToken, liveJourneyApiPath, parseLiveJourneyView,
  type LiveJourneySnapshot, type LiveJourneyView,
} from '@/lib/transit/live-journey';
import type { TransitMapMarker, TransitMapModel } from '@/lib/transit/map-model';
import { TRANSIT_BASEMAP_OPACITY } from '@/lib/transit/map-style';
import { getModePresentation } from '@/lib/transit/presentation';
import { TRANSIT_EXPLORE_CENTER } from './transit-explore-map';
import { drawLeafletTransitRoute } from './TransitRouteMap';

const pollInterval = 6_000;
const requestTimeout = 12_000;
const staleAfter = 30_000;
const istanbulTime = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', timeStyle: 'medium' });

type Itinerary = Pick<LiveJourneySnapshot, 'steps' | 'destination'>;
type Position = NonNullable<LiveJourneySnapshot['position']>;
type Connection = 'connecting' | 'connected' | 'offline' | 'ended';
type ViewerState = { connection: Connection; view: LiveJourneyView | null };

function subscribeToHash(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

function readToken() {
  const token = window.location.hash.slice(1);
  return isLiveJourneyToken(token) ? token : null;
}

function useLiveJourney(token: string) {
  const [state, setState] = useState<ViewerState>({ connection: 'connecting', view: null });

  useEffect(() => {
    let activeRequest: AbortController | null = null;
    let expiryTimer: number | undefined;
    let expiresAt: number | undefined;
    let stopped = false;
    let itinerary: Itinerary | undefined;
    let itineraryKey: string | undefined;

    function cancelRequest() {
      activeRequest?.abort();
      activeRequest = null;
    }

    function endSharing() {
      stopped = true;
      cancelRequest();
      window.clearInterval(interval);
      window.clearTimeout(expiryTimer);
      itinerary = undefined;
      itineraryKey = undefined;
      setState({ connection: 'ended', view: null });
    }

    function clearExpiredView() {
      window.clearTimeout(expiryTimer);
      expiresAt = undefined;
      itinerary = undefined;
      itineraryKey = undefined;
      setState((previous) => previous.view ? {
        connection: previous.connection === 'offline' ? 'offline' : 'connecting', view: null,
      } : previous);
    }

    function markOffline() {
      if (!stopped) setState((previous) => previous.connection === 'offline' ? previous : { ...previous, connection: 'offline' });
    }

    async function poll() {
      if (stopped || document.visibilityState !== 'visible') return;
      if (expiresAt !== undefined && expiresAt <= Date.now()) clearExpiredView();
      if (activeRequest) return;
      if (!navigator.onLine) {
        markOffline();
        return;
      }

      const controller = new AbortController();
      activeRequest = controller;
      const timeout = window.setTimeout(() => controller.abort(), requestTimeout);
      try {
        const response = await fetch(liveJourneyApiPath, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal,
        });
        if (activeRequest !== controller) return;
        if (response.status === 404 || response.status === 410) {
          endSharing();
          return;
        }
        if (!response.ok) throw new Error('Yolculuk verisi alınamadı');
        const view = parseLiveJourneyView(await response.json());
        if (activeRequest !== controller) return;
        if (!view) throw new Error('Yolculuk verisi geçersiz');
        const expiresIn = view.expiresAt - Date.now();
        if (expiresIn <= 0) {
          clearExpiredView();
          return;
        }

        expiresAt = view.expiresAt;
        window.clearTimeout(expiryTimer);
        expiryTimer = window.setTimeout(clearExpiredView, expiresIn);
        const nextItinerary = { steps: view.snapshot.steps, destination: view.snapshot.destination };
        const nextKey = JSON.stringify(nextItinerary);
        if (!itinerary || itineraryKey !== nextKey) {
          itineraryKey = nextKey;
          itinerary = nextItinerary;
        }
        setState({ connection: 'connected', view: { ...view, snapshot: { ...view.snapshot, ...itinerary } } });
      } catch {
        if (activeRequest === controller) markOffline();
      } finally {
        window.clearTimeout(timeout);
        if (activeRequest === controller) activeRequest = null;
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') void poll();
      else cancelRequest();
    }

    function onOffline() {
      cancelRequest();
      markOffline();
    }

    const interval = window.setInterval(poll, pollInterval);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', poll);
    window.addEventListener('offline', onOffline);
    queueMicrotask(() => { void poll(); });

    return () => {
      stopped = true;
      cancelRequest();
      window.clearInterval(interval);
      window.clearTimeout(expiryTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', poll);
      window.removeEventListener('offline', onOffline);
    };
  }, [token]);

  return state;
}

type Leaflet = typeof import('leaflet');

function buildMapModel(leaflet: Leaflet, { steps, destination }: Itinerary): TransitMapModel {
  const bounds = leaflet.latLngBounds([]);
  const markers = new Map<string, TransitMapMarker>();
  function addPoint(point: NonNullable<Itinerary['destination']>, role: 'board' | 'alight' | 'destination', action: string) {
    bounds.extend(point.coordinate);
    const key = point.coordinate.join(',');
    const item = { name: point.name, code: point.code, role, action };
    const existing = markers.get(key);
    if (existing) existing.points.push(item);
    else markers.set(key, { coordinate: point.coordinate, highlighted: false, points: [item] });
  }

  const segments = steps.map((step, index) => {
    step.geometry.forEach((coordinate) => bounds.extend(coordinate));
    if (step.kind === 'ride') {
      addPoint(step.board, 'board', 'Biniş');
      addPoint(step.alight, 'alight', 'İniş');
    }
    return { mode: step.mode, coordinates: step.geometry, color: getModePresentation(step.mode).color,
      dashed: false, highlighted: index === 0 };
  });
  if (destination) addPoint(destination, 'destination', 'Varış');
  const extent: TransitMapModel['bounds'] = bounds.isValid()
    ? [[bounds.getSouth(), bounds.getWest()], [bounds.getNorth(), bounds.getEast()]] : null;
  return { segments, markers: [...markers.values()], bounds: extent, hasApproximateGeometry: false };
}

type MapState = { leaflet: Leaflet; map: LeafletMap };

function LiveJourneyMap({ steps, destination, position }: Itinerary & { position: Position | null }) {
  const container = useRef<HTMLDivElement>(null);
  const currentMap = useRef<MapState | null>(null);
  const cameraPositioned = useRef(false);
  const locationOverlay = useRef<{ marker: Marker; accuracy: Circle } | null>(null);
  const [mapState, setMapState] = useState<MapState | 'unavailable' | null>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let map: LeafletMap | undefined;
    let observer: ResizeObserver | undefined;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([leaflet]) => {
      if (disposed) return;
      map = leaflet.map(element, { scrollWheelZoom: false });
      compactLeafletAttribution(map);
      leaflet.tileLayer(OPENSTREETMAP_TILE_URL, {
        maxZoom: 19, opacity: TRANSIT_BASEMAP_OPACITY, attribution: OPENSTREETMAP_ATTRIBUTION, referrerPolicy: 'origin',
      }).addTo(map);
      observer = new ResizeObserver(() => map?.invalidateSize({ pan: false }));
      observer.observe(element);
      const state = { leaflet, map };
      currentMap.current = state;
      setMapState(state);
    }).catch(() => {
      if (!disposed) setMapState('unavailable');
    });
    return () => {
      disposed = true;
      observer?.disconnect();
      currentMap.current = null;
      cameraPositioned.current = false;
      locationOverlay.current = null;
      map?.remove();
    };
  }, []);

  useEffect(() => {
    if (!mapState || mapState === 'unavailable' || currentMap.current !== mapState) return;
    const { leaflet, map } = mapState;
    const model = buildMapModel(leaflet, { steps, destination });
    if (!model.bounds) return;
    if (!cameraPositioned.current) {
      cameraPositioned.current = true;
      map.fitBounds(model.bounds, { padding: [28, 28], maxZoom: 16, animate: false });
    }
    return drawLeafletTransitRoute(leaflet, map, model, 'compact');
  }, [mapState, steps, destination]);

  useEffect(() => {
    if (!mapState || mapState === 'unavailable' || currentMap.current !== mapState) return;
    const { leaflet, map } = mapState;
    const location = locationOverlay.current;
    if (!position) {
      location?.marker.remove();
      location?.accuracy.remove();
      locationOverlay.current = null;
      if (!cameraPositioned.current) map.setView(TRANSIT_EXPLORE_CENTER, 11, { animate: false });
      return;
    }
    const point: Coordinate = [position.latitude, position.longitude];
    if (!cameraPositioned.current) {
      cameraPositioned.current = true;
      map.setView(point, 15, { animate: false });
    }
    if (location) {
      location.marker.setLatLng(point);
      location.accuracy.setLatLng(point).setRadius(position.accuracy);
    } else {
      const accuracy = leaflet.circle(point, { radius: position.accuracy, color: '#2563eb', weight: 1, fillOpacity: 0.14, interactive: false }).addTo(map);
      const marker = leaflet.marker(point, { keyboard: false, interactive: false, zIndexOffset: 2000,
        icon: leaflet.divIcon({ className: 'rounded-full border-[3px] border-white bg-blue-600 shadow-md', iconSize: [18, 18] }) }).addTo(map);
      marker.getElement()?.setAttribute('role', 'img');
      marker.getElement()?.setAttribute('aria-label', 'Paylaşılan konum');
      locationOverlay.current = { marker, accuracy };
    }
  }, [mapState, position]);

  function showPosition() {
    const map = currentMap.current?.map;
    if (map && position) map.setView([position.latitude, position.longitude], Math.max(map.getZoom(), 15), { animate: false });
  }

  return (
    <MapFullscreenFrame className="h-64 overflow-hidden rounded-2xl border border-gray-200 bg-gray-100 sm:h-80" onFullscreenChange={() => currentMap.current?.map.invalidateSize()}>
      <div ref={container} role="region" aria-label="Canlı yolculuk haritası" className="map-fullscreen-canvas h-full" />
      {(!mapState || mapState === 'unavailable') && (
        <p role="status" className="absolute inset-0 grid place-items-center text-sm text-gray-600">
          {mapState ? 'Harita yüklenemedi.' : 'Harita yükleniyor…'}
        </p>
      )}
      {mapState && mapState !== 'unavailable' && position && (
        <button type="button" onClick={showPosition} aria-label="Paylaşılan konumu göster" title="Paylaşılan konumu göster"
          className="absolute right-2 bottom-7 z-[800] grid size-10 place-items-center rounded-lg bg-white text-brand-dark-blue shadow-md ring-1 ring-gray-200 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
          <LocateFixed aria-hidden="true" className="size-4" />
        </button>
      )}
    </MapFullscreenFrame>
  );
}

function LocationTime({ recordedAt }: Pick<Position, 'recordedAt'>) {
  const [stale, setStale] = useState(() => Date.now() - recordedAt >= staleAfter);
  useEffect(() => {
    const timer = window.setTimeout(() => setStale(true), Math.max(0, recordedAt + staleAfter - Date.now()));
    return () => window.clearTimeout(timer);
  }, [recordedAt]);
  const date = new Date(recordedAt);
  return (
    <p className="min-w-0 text-xs text-gray-600">
      Son konum <time dateTime={date.toISOString()} className="font-semibold tabular-nums">{istanbulTime.format(date)}</time>
      {stale && <span className="font-semibold text-amber-800"> · Güncel değil</span>}
    </p>
  );
}

function RemainingSteps({ steps }: Pick<Itinerary, 'steps'>) {
  return (
    <section aria-label="Kalan rota" className="rounded-2xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
      <h2 className="text-sm font-bold text-brand-dark-blue">Kalan rota</h2>
      <ol className="mt-1 divide-y divide-gray-100">
        {steps.map((step, index) => (
          <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-sm text-gray-700">
            <p className="font-semibold text-brand-dark-blue">
              {step.kind === 'ride' ? `${step.lineCode} · ${getModePresentation(step.mode).label}` : 'Yürüme'}
            </p>
            <span className="text-xs tabular-nums">{step.durationMinutes} dk</span>
            {step.kind === 'ride' && (
              <p className="w-full text-xs wrap-break-word">{step.board.name} → {step.alight.name}{step.headsign && ` · ${step.headsign} yönü`}</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function ViewerMessage({ children }: { children: string }) {
  return <p role="status" className="rounded-2xl border border-gray-200 bg-white px-4 py-5 text-sm text-gray-700 shadow-sm">{children}</p>;
}

function ActiveJourney({ token }: { token: string }) {
  const { connection, view } = useLiveJourney(token);
  if (connection === 'ended') return <ViewerMessage>Bu paylaşım sona erdi veya bağlantı geçerli değil.</ViewerMessage>;
  if (!view) return <ViewerMessage>{connection === 'offline' ? 'Yolculuk bilgileri alınamadı. Bağlantı yeniden deneniyor.' : 'Canlı yolculuk bilgileri bekleniyor…'}</ViewerMessage>;
  const { snapshot } = view;
  const { destination, steps, position, title, detail, currentLine, nextLine, remainingStops } = snapshot;
  const stopsLeft = remainingStops ? `${remainingStops} durak kaldı` : undefined;

  return (
    <div className="grid min-w-0 gap-3">
      {connection === 'offline' && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Bağlantı kesildi. Son alınan yolculuk bilgileri gösteriliyor.
        </p>
      )}
      <section aria-label="Yolculuğun güncel adımı" className="grid min-w-0 gap-2 rounded-2xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
        <div role="status" aria-atomic="true">
          <h2 className="font-bold text-brand-dark-blue wrap-break-word">{title}</h2>
          {detail && detail !== currentLine && <p className="mt-0.5 text-sm text-gray-700 wrap-break-word">{detail}</p>}
          {(currentLine || nextLine || stopsLeft) && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-700">
              {currentLine && <span>Hat <strong>{currentLine}</strong></span>}
              {nextLine && nextLine !== currentLine && <span>Sıradaki hat <strong>{nextLine}</strong></span>}
              {stopsLeft && <span>{stopsLeft}</span>}
            </div>
          )}
        </div>
        {destination && <p className="text-xs text-gray-700 wrap-break-word">Varış <strong>{destination.name}</strong></p>}
        {position ? <LocationTime key={position.recordedAt} recordedAt={position.recordedAt} /> : <p className="text-xs text-gray-600">Paylaşılan konum bekleniyor.</p>}
      </section>
      <LiveJourneyMap steps={steps} destination={destination} position={position} />
      {steps.length > 0 && <RemainingSteps steps={steps} />}
    </div>
  );
}

export default function TransitLiveJourneyViewer() {
  const token = useSyncExternalStore<string | null | undefined>(subscribeToHash, readToken, () => undefined);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-3 px-3 py-4 sm:px-6 sm:py-6">
      <h1 className="flex items-center gap-2 text-lg font-bold text-brand-dark-blue sm:text-xl">
        <Navigation aria-hidden="true" className="size-5 shrink-0" /> Canlı yolculuk
      </h1>
      {token === undefined && <ViewerMessage>Canlı yolculuk bilgileri bekleniyor…</ViewerMessage>}
      {token === null && <ViewerMessage>Bu yolculuk bağlantısı geçerli değil.</ViewerMessage>}
      {token && <ActiveJourney key={token} token={token} />}
    </div>
  );
}
