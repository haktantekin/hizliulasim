'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type Dispatch, type ReactNode } from 'react';
import { ArrowLeft, ArrowLeftRight, ChevronUp, Download, Info, Maximize2, Navigation, WifiOff } from 'lucide-react';
import { requestTransitRoutes, TransitRouteError } from '@/lib/transit/client';
import type { TransitItinerary as TransitRouteItinerary } from '@/lib/transit/contracts';
import { hasOfflineTransitRoute, offlineTransitRouteChangeEvent, offlineTransitRouteUrl, saveOfflineTransitRoute } from '@/lib/transit/offline-route';
import { formatIstanbulPlannerTime, getArrivalInputError, parseIstanbulTimeInput } from '@/lib/transit/planner-time';
import {
  createPlannerState,
  getCurrentDepartureAt,
  getCurrentLocationButtonVisibility,
  getItinerarySummary,
  isPlannerLocation,
  reducePlanner,
  type PlannerAction,
  type PlannerEndpointRole,
  type PlannerLookup,
  type PlannerPrediction,
  type PlannerRoute,
} from '@/lib/transit/presentation';
import { buildTransitPlannerUrl, type PlannerLocation, type ShareablePlannerState } from '@/lib/transit/share-url';
import type { NearbyDeparturesStop } from '@/lib/transit/nearby-departures-contract';
import { getFavoriteStopId, type SavedTransitStop, type TransitShortcut } from '@/lib/transit/saved-transit';
import { useAppSelector } from '@/store/hooks';
import TransitAlternatives from './TransitAlternatives';
import TransitItinerary from './TransitItinerary';
import TransitJourneyPanel from './TransitJourneyPanel';
import TransitLocationField from './TransitLocationField';
import TransitNearbyDepartures from './TransitNearbyDepartures';
import TransitPlannerOptions from './TransitPlannerOptions';
import TransitPlannerStatus from './TransitPlannerStatus';
import TransitRouteMapLoader from './TransitRouteMapLoader';
import TransitSavedShortcuts, { TransitSavedPanel, type TransitSavedPanelView } from './TransitSavedShortcuts';
import TransitSummary from './TransitSummary';
import { useTransitJourney } from './useTransitJourney';
import { useSavedTransit } from './useSavedTransit';
import { TRANSIT_MAP_DESKTOP_QUERY, type TransitExplorePoint, type TransitMapInsets } from './transit-explore-map';
import styles from './TransitPlanner.module.css';

const TransitExploreMap = dynamic(() => import('./TransitExploreMap'), {
  ssr: false,
  loading: () => <p role="status" className="absolute inset-0 grid place-items-center text-sm text-gray-600">Harita yükleniyor…</p>,
});

const emptyInsets = { top: 0, right: 0, bottom: 0, left: 0 } satisfies TransitMapInsets;
const idleLookup = { kind: 'idle' } satisfies PlannerLookup;

type OfflineSaveState = { itinerary: TransitRouteItinerary; status: 'saving' | 'saved' | 'error' };
const offlineSaveMessages = {
  saving: 'Çevrimdışı rota kaydediliyor.',
  saved: 'Rota bu cihaza kaydedildi.',
  error: 'Rota kaydedilemedi. Tekrar deneyin.',
};

function subscribeToOfflineRoute(listener: () => void) {
  const events = [offlineTransitRouteChangeEvent, 'storage', 'pageshow'];
  events.forEach((event) => window.addEventListener(event, listener));
  return () => events.forEach((event) => window.removeEventListener(event, listener));
}

function hasOfflineRouteOnServer() {
  return false;
}

export interface TransitPlannerProps {
  variant: 'full' | 'home' | 'detail';
  fixedDestination?: PlannerLocation;
  initialState?: Partial<ShareablePlannerState>;
  mapboxAccessToken?: string;
  sourceNotice?: ReactNode;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function readPredictions(payload: unknown): PlannerPrediction[] {
  if (!isRecord(payload) || !Array.isArray(payload.predictions)) throw new Error('Invalid place suggestions');
  const results = new Map<string, PlannerPrediction>();
  for (const prediction of payload.predictions) {
    if (isRecord(prediction) && typeof prediction.place_id === 'string' && prediction.place_id
      && typeof prediction.description === 'string' && prediction.description.trim()) {
      results.set(prediction.place_id, { id: prediction.place_id, description: prediction.description });
    }
  }
  return [...results.values()];
}

async function fetchPlaceData(path: 'autocomplete' | 'details', params: URLSearchParams, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`/api/maps/${path}?${params}`, { signal });
  if (!response.ok) throw new Error('Place lookup failed');
  return response.json();
}

function useLocationLookup(role: PlannerEndpointRole, lookup: PlannerLookup, dispatch: Dispatch<PlannerAction>) {
  useEffect(() => {
    if (lookup.kind === 'geolocation') {
      const { id } = lookup;
      let active = true;
      function fail(message: string) {
        if (active) dispatch({ type: 'lookup-failed', role, id, message });
      }
      if (!navigator.geolocation) {
        fail('Tarayıcınız konum paylaşımını desteklemiyor. Bir yer arayabilirsiniz.');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (active) {
            const value = { name: 'Konumum', latitude: coords.latitude, longitude: coords.longitude };
            dispatch({ type: 'resolve-location', role, id, value });
          }
        },
        (error) => fail(error.code === 1
          ? 'Konum izni verilmedi. Bir yer arayabilirsiniz.'
          : 'Konumunuz alınamadı. Bir yer arayabilir veya tekrar deneyebilirsiniz.'),
        { timeout: 10000 },
      );
      return () => { active = false; };
    }
    if (lookup.kind !== 'search' && lookup.kind !== 'details') return;

    const { id } = lookup;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        if (lookup.kind === 'search') {
          const payload = await fetchPlaceData('autocomplete', new URLSearchParams({ input: lookup.query }), signal);
          if (!signal.aborted) dispatch({ type: 'suggestions', role, id, predictions: readPredictions(payload) });
        } else {
          const { prediction } = lookup;
          const payload = await fetchPlaceData('details', new URLSearchParams({ place_id: prediction.id }), signal);
          if (!isRecord(payload) || typeof payload.lat !== 'number' || typeof payload.lng !== 'number') {
            throw new Error('Invalid place coordinates');
          }
          const value = { name: prediction.description, latitude: payload.lat, longitude: payload.lng };
          if (!signal.aborted) dispatch({ type: 'resolve-location', role, id, value });
        }
      } catch {
        if (!signal.aborted) dispatch({
          type: 'lookup-failed', role, id, message: lookup.kind === 'search'
            ? 'Yer araması yapılamadı. Tekrar deneyin.'
            : 'Seçilen yerin koordinatları alınamadı. Başka bir yer seçebilirsiniz.',
        });
      }
    }, lookup.kind === 'search' ? 300 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [dispatch, lookup, role]);
}

function useRouteRequest(route: PlannerRoute, dispatch: Dispatch<PlannerAction>) {
  const request = route.kind === 'loading' ? route : null;
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { id, origin, destination, preference, travelMode } = request;

    // A deferred start lets the development effect replay cancel the first setup before it sends a request.
    queueMicrotask(async () => {
      if (signal.aborted) return;
      const departureAt = request.departureAt ? new Date(request.departureAt) : new Date();
      try {
        const { itineraries, metadata } = await requestTransitRoutes({
          origin: [origin.latitude, origin.longitude],
          destination: [destination.latitude, destination.longitude],
          departureAt,
          ...(request.arrivalAt && { arrivalAt: new Date(request.arrivalAt) }),
          preference,
          travelMode,
        }, signal);
        if (!signal.aborted) dispatch({
          type: 'route-succeeded', id, departureAt: departureAt.toISOString(), alternatives: itineraries,
          providerCoverage: metadata.providerCoverage,
        });
      } catch (error) {
        if (!signal.aborted) dispatch({
          type: 'route-failed',
          id,
          message: error instanceof TransitRouteError ? error.message : new TransitRouteError('DATA_UNAVAILABLE').message,
        });
      }
    });
    return () => controller.abort();
  }, [dispatch, request]);
}

function useMapOverlayInsets(enabled: boolean) {
  const screenRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const [insets, setInsets] = useState<TransitMapInsets>(emptyInsets);
  const [navigationOffset, setNavigationOffset] = useState(0);

  useEffect(() => {
    const screen = screenRef.current;
    const search = searchRef.current;
    const results = resultsRef.current;
    if (!enabled || !screen || !search || !results) return;
    const navigation = document.querySelector('[data-site-bottom-bar]');

    let frame = 0;
    function scheduleMeasurement() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!screen || !search || !results) return;
        const bounds = screen.getBoundingClientRect();
        const searchBounds = search.getBoundingClientRect();
        const resultBounds = results.getBoundingClientRect();
        const navigationBounds = navigation?.getBoundingClientRect();
        const navigationOffset = navigationBounds?.height ? Math.max(0, Math.ceil(bounds.bottom - navigationBounds.top)) : 0;
        const sheetOffset = resultBounds.height > 0 ? Math.ceil(bounds.bottom - resultBounds.top + 8) : 0;
        const wide = window.matchMedia(TRANSIT_MAP_DESKTOP_QUERY).matches;
        const next = {
          top: wide ? 0 : Math.ceil(searchBounds.bottom - bounds.top + 8),
          right: 0,
          bottom: Math.max(navigationOffset, wide ? 0 : sheetOffset),
          left: wide ? Math.ceil(searchBounds.right - bounds.left + 12) : 0,
        };
        setInsets((previous) => previous.top === next.top && previous.bottom === next.bottom && previous.left === next.left
          ? previous : next);
        setNavigationOffset(navigationOffset);
      });
    }

    const observer = new ResizeObserver(scheduleMeasurement);
    observer.observe(screen);
    observer.observe(search);
    observer.observe(results);
    if (navigation) observer.observe(navigation);
    scheduleMeasurement();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [enabled]);

  return { screenRef, searchRef, resultsRef, insets, navigationOffset };
}

function PlannerControls({ variant, fixedDestination, initialState, mapboxAccessToken, sourceNotice }: TransitPlannerProps) {
  const [state, dispatch] = useReducer(
    reducePlanner, { initialState, fixedDestination },
    (props) => createPlannerState(props.initialState, props.fixedDestination),
  );
  const { origin, destination, destinationLocked, preference, travelMode, route, arrivalInput } = state;
  const compact = variant !== 'full';
  const { screenRef, searchRef, resultsRef, insets, navigationOffset } = useMapOverlayInsets(!compact);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileLayerSlot, setMobileLayerSlot] = useState<HTMLDivElement | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [arrivalClock, setArrivalClock] = useState<number>();
  const [nearbyAnchor, setNearbyAnchor] = useState<PlannerLocation | null>(null);
  const [savedPanel, setSavedPanel] = useState<TransitSavedPanelView | null>(null);
  const [savedMessage, setSavedMessage] = useState('');
  const [offlineSave, setOfflineSave] = useState<OfflineSaveState | null>(null);
  const hasOfflineRoute = useSyncExternalStore(subscribeToOfflineRoute, hasOfflineTransitRoute, hasOfflineRouteOnServer);
  const [{ destination: shortcutLocation }, editShortcut] = useReducer(reducePlanner, {}, createPlannerState);
  const { saved, ready, authLoading, error, isAccount, isSaving, retry, setPlace, toggleStop, removeStop } = useSavedTransit(!compact);
  const favoriteStopIds = useMemo(() => new Set(saved.stops.map(({ id }) => id)), [saved.stops]);
  const searchId = useId();
  const detailsId = useId();
  const detailsToggle = useRef<HTMLButtonElement>(null);
  const nearbyButton = useRef<HTMLButtonElement>(null);
  const journeyStartButton = useRef<HTMLButtonElement>(null);
  const shortcutControls = useRef<HTMLDivElement>(null);
  const savedTrigger = useRef<TransitShortcut | 'stops'>('stops');
  const activeSavedPanel = useRef<TransitSavedPanelView | null>(null);
  useEffect(() => { activeSavedPanel.current = savedPanel; }, [savedPanel]);
  useLocationLookup('origin', origin.lookup, dispatch);
  useLocationLookup('destination', destination.lookup, dispatch);
  useLocationLookup('destination', savedPanel?.kind === 'place' ? shortcutLocation.lookup : idleLookup, editShortcut);
  useRouteRequest(route, dispatch);

  const routeByArrival = arrivalInput !== null;
  useEffect(() => {
    if (!routeByArrival) return;
    const updateClock = () => setArrivalClock(Date.now());
    const initial = window.setTimeout(updateClock, 0);
    const tick = window.setInterval(updateClock, 30_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(tick);
    };
  }, [routeByArrival]);

  const currentLocationButtons = getCurrentLocationButtonVisibility(variant, origin, destination);
  const canCalculate = Boolean(origin.value && destination.value);
  const arrival = arrivalInput === null ? undefined : parseIstanbulTimeInput(arrivalInput);
  const arrivalError = routeByArrival ? getArrivalInputError(arrival, arrivalClock) : undefined;
  const activeItinerary = route.kind === 'success' ? route.alternatives[route.selectedAlternative] : null;
  const googleWalking = !compact && activeItinerary?.metadata.dataVersion === 'google-directions';
  const journey = useTransitJourney(compact || googleWalking ? null : activeItinerary);
  const journeyStep = journey.description;
  const showRouteResult = !nearbyAnchor && !journeyStep && !savedPanel;
  const canStartJourney = Boolean(!googleWalking && activeItinerary?.steps.length);
  const canSaveOffline = Boolean(activeItinerary?.steps.length && origin.value && destination.value);
  const offlineSaveStatus = offlineSave?.itinerary === activeItinerary && (offlineSave.status !== 'saved' || hasOfflineRoute)
    ? offlineSave.status
    : undefined;
  const googleWalkingUrl = googleWalking && origin.value && destination.value
    ? `https://www.google.com/maps/dir/?${new URLSearchParams({
      api: '1',
      origin: `${origin.value.latitude},${origin.value.longitude}`,
      destination: `${destination.value.latitude},${destination.value.longitude}`,
      travelmode: 'walking',
    })}`
    : null;
  const fieldLayout = !compact ? 'grid-cols-[minmax(0,1fr)_auto] gap-1.5'
    : destinationLocked ? 'gap-3 sm:grid-cols-2' : 'gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]';

  const selectMapDestination = useCallback(({ name, latitude, longitude }: TransitExplorePoint) => {
    dispatch({ type: 'select-map-point', role: 'destination', value: { name, latitude, longitude } });
    setNearbyAnchor(null);
    setSavedPanel(null);
    setMobileSearchOpen(true);
  }, []);

  const openNearby = useCallback((anchor: PlannerLocation) => {
    setSavedPanel(null);
    setNearbyAnchor(anchor);
  }, []);

  function routeToSaved(destination: PlannerLocation) {
    setSavedPanel(null);
    setNearbyAnchor(null);
    setDetailsOpen(false);
    setMobileSearchOpen(true);
    dispatch({ type: 'route-to-saved', destination, departureAt: getCurrentDepartureAt() });
  }

  function openSavedPanel(panel: TransitSavedPanelView) {
    setSavedMessage('');
    setNearbyAnchor(null);
    setMobileSearchOpen(false);
    setSavedPanel(panel);
  }

  function editSavedPlace(shortcut: TransitShortcut) {
    const value = saved.places[shortcut];
    editShortcut(value
      ? { type: 'select-map-point', role: 'destination', value }
      : { type: 'edit-location', role: 'destination', query: '' });
    openSavedPanel({ kind: 'place', shortcut });
  }

  function useShortcut(shortcut: TransitShortcut) {
    const value = saved.places[shortcut];
    if (value) routeToSaved(value);
    else {
      savedTrigger.current = shortcut;
      editSavedPlace(shortcut);
    }
  }

  function closeSaved() {
    setSavedPanel(null);
    shortcutControls.current?.querySelector<HTMLButtonElement>(`[data-saved-shortcut="${savedTrigger.current}"]`)?.focus({ preventScroll: true });
  }

  async function saveShortcut() {
    if (savedPanel?.kind !== 'place' || !shortcutLocation.value) return;
    const didSave = await setPlace(savedPanel.shortcut, shortcutLocation.value);
    if (activeSavedPanel.current !== savedPanel) return;
    if (didSave) closeSaved();
    else setSavedMessage('Adres kaydedilemedi. Tekrar deneyin.');
  }

  async function removeSavedPlace(shortcut: TransitShortcut) {
    const didRemove = await setPlace(shortcut, null);
    if (activeSavedPanel.current === savedPanel) setSavedMessage(didRemove ? '' : 'Adres kaldırılamadı. Tekrar deneyin.');
  }

  async function removeSavedStop({ id }: SavedTransitStop) {
    const didRemove = await removeStop(id);
    if (activeSavedPanel.current === savedPanel) setSavedMessage(didRemove ? '' : 'Durak kaldırılamadı. Tekrar deneyin.');
  }

  function toggleFavoriteStop(stop: NearbyDeparturesStop) {
    const [latitude, longitude] = stop.coordinate;
    return toggleStop({ id: getFavoriteStopId(stop), name: stop.name, latitude, longitude, ...(stop.stopCode && { stopCode: stop.stopCode }) });
  }

  function closeNearby() {
    setNearbyAnchor(null);
    nearbyButton.current?.focus({ preventScroll: true });
  }

  function startJourney() {
    setMobileSearchOpen(false);
    journey.start();
  }

  async function saveCurrentRouteOffline() {
    if (!activeItinerary || !origin.value || !destination.value || offlineSave?.status === 'saving') return;
    setOfflineSave({ itinerary: activeItinerary, status: 'saving' });
    try {
      await saveOfflineTransitRoute({ origin: origin.value.name, destination: destination.value.name, itinerary: activeItinerary });
      setOfflineSave({ itinerary: activeItinerary, status: 'saved' });
    } catch {
      setOfflineSave({ itinerary: activeItinerary, status: 'error' });
    }
  }

  function stopJourney() {
    journey.stop();
    requestAnimationFrame(() => journeyStartButton.current?.focus({ preventScroll: true }));
  }

  function collapseMobileDetails() {
    if (!compact && !window.matchMedia(TRANSIT_MAP_DESKTOP_QUERY).matches) {
      setDetailsOpen(false);
      detailsToggle.current?.focus({ preventScroll: true });
    }
  }

  function submitRoute(type: 'submit-route' | 'retry-route') {
    const now = new Date();
    if (routeByArrival) {
      setArrivalClock(now.getTime());
      if (getArrivalInputError(arrival, now.getTime())) return;
    }
    setDetailsOpen(false);
    setNearbyAnchor(null);
    setSavedPanel(null);
    dispatch({ type, departureAt: getCurrentDepartureAt(now) });
  }

  const controls = (
    <>
      <div className={`grid items-start ${fieldLayout}`}>
        <TransitLocationField
          role="origin"
          {...origin}
          allowCurrentLocation={currentLocationButtons.origin}
          dispatch={dispatch}
        />
        {!destinationLocked && (
          <button
            type="button"
            aria-label="Başlangıç ve hedefin yerini değiştir"
            disabled={!canCalculate}
            onClick={() => dispatch({ type: 'swap-locations' })}
            className={`min-h-10 justify-self-center place-items-center rounded-xl border border-gray-200 bg-white px-3 text-brand-soft-blue hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-40 ${compact ? 'hidden sm:mt-6 sm:grid' : 'col-start-2 row-span-2 row-start-1 grid self-center'}`}
          >
            <ArrowLeftRight aria-hidden="true" className="size-4" />
          </button>
        )}
        <TransitLocationField
          role="destination"
          {...destination}
          locked={destinationLocked}
          allowCurrentLocation={currentLocationButtons.destination}
          dispatch={dispatch}
        />
      </div>
      <TransitPlannerOptions
        travelMode={travelMode}
        onTravelModeChange={(value) => dispatch({ type: 'set-travel-mode', travelMode: value })}
        preference={preference}
        onPreferenceChange={(value) => dispatch({ type: 'set-preference', preference: value })}
        arrivalInput={arrivalInput}
        arrivalClock={arrivalClock}
        arrivalError={arrivalError}
        onArrivalInputChange={(value) => {
          if (value !== null) setArrivalClock(Date.now());
          dispatch({ type: 'set-arrival-input', value });
        }}
      />
      <TransitPlannerStatus
        route={route}
        canCalculate={canCalculate && !arrivalError}
        onCancel={() => dispatch({ type: 'cancel-route' })}
        onSubmit={() => submitRoute('submit-route')}
        onRetry={() => submitRoute('retry-route')}
      />
    </>
  );

  const arrivalSummary = route.kind === 'success' && route.arrivalAt && activeItinerary && (
    <dl className="grid gap-0.5 rounded-lg bg-blue-50 px-2.5 py-2 text-xs leading-snug text-brand-dark-blue">
      <div className="flex flex-wrap justify-between gap-x-2">
        <dt>Hedef varış</dt>
        <dd className="font-semibold tabular-nums"><time dateTime={route.arrivalAt}>{formatIstanbulPlannerTime(route.arrivalAt)}</time></dd>
      </div>
      <div className="flex flex-wrap justify-between gap-x-2">
        <dt>Önerilen çıkış</dt>
        <dd className="font-semibold tabular-nums"><time dateTime={activeItinerary.departureAt ?? activeItinerary.departureTime}>
          {activeItinerary.departureAt ? formatIstanbulPlannerTime(activeItinerary.departureAt) : activeItinerary.departureTime}
        </time></dd>
      </div>
      {activeItinerary.arrivalAt && (
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt>Planlanan varış</dt>
          <dd className="font-semibold tabular-nums"><time dateTime={activeItinerary.arrivalAt}>{formatIstanbulPlannerTime(activeItinerary.arrivalAt)}</time></dd>
        </div>
      )}
    </dl>
  );

  const offlineSaveButton = canSaveOffline && (
    <button
      type="button"
      aria-disabled={offlineSave?.status === 'saving'}
      onClick={saveCurrentRouteOffline}
      className="inline-flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2 text-center text-xs leading-tight font-semibold text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue aria-disabled:cursor-wait aria-disabled:opacity-60 sm:text-sm"
    >
      <Download aria-hidden="true" className="size-4 shrink-0" />
      {offlineSaveStatus === 'saving' ? 'Kaydediliyor…' : 'Çevrimdışı kaydet'}
    </button>
  );

  const offlineSaveFeedback = canSaveOffline && (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${!offlineSaveStatus || offlineSaveStatus === 'saving' ? 'sr-only' : ''}`}>
      <p role="status" className={offlineSaveStatus === 'error' ? 'text-red-800' : 'text-gray-700'}>
        {offlineSaveStatus && offlineSaveMessages[offlineSaveStatus]}
      </p>
      {offlineSaveStatus === 'saved' && (
        <a href={offlineTransitRouteUrl} className="rounded-sm font-semibold text-brand-soft-blue underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue">
          Çevrimdışı rotayı aç
        </a>
      )}
    </div>
  );

  const result = route.kind === 'success' && activeItinerary && (
    <div className="grid gap-2">
      {arrivalSummary && <div className={compact ? undefined : 'hidden md:block'}>{arrivalSummary}</div>}
      {route.alternatives.length > 1 ? (
        <TransitAlternatives
          alternatives={route.alternatives}
          selectedAlternative={route.selectedAlternative}
          onSelect={(index) => {
            dispatch({ type: 'select-alternative', index });
            collapseMobileDetails();
          }}
        />
      ) : (
        <div className={`rounded-xl bg-brand-light-blue/30 p-3 ${compact ? '' : 'hidden md:block'}`}>
          <TransitSummary itinerary={activeItinerary} />
        </div>
      )}
      {compact && canSaveOffline && (
        <div className="grid justify-items-start gap-1">
          {offlineSaveButton}
          {offlineSaveFeedback}
        </div>
      )}
      <TransitItinerary
        itinerary={activeItinerary}
        compact={compact}
        selectedStep={route.selectedStep}
        onSelectStep={googleWalking ? undefined : (index) => {
          dispatch({ type: 'select-step', index });
          collapseMobileDetails();
        }}
        providerCoverage={route.providerCoverage}
      />
      {compact && (
        <TransitRouteMapLoader
          itinerary={activeItinerary}
          size="compact"
          selectedAlternative={route.selectedAlternative}
          selectedStep={route.selectedStep}
        />
      )}
      {googleWalkingUrl && (
        <a href={googleWalkingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center justify-self-start rounded text-sm font-semibold text-brand-soft-blue underline underline-offset-2">
          <span>Yürüyüş rotasını <span translate="no">Google Maps</span>’te aç</span>
        </a>
      )}
      {compact && origin.value && destination.value && (
        // The coordinate-bearing URL needs a document load for the planner's telemetry sanitization.
        <a
          href={buildTransitPlannerUrl({
            origin: origin.value,
            destination: destination.value,
            departureAt: route.departureAt,
            arrivalAt: route.arrivalAt,
            preference,
            travelMode,
            selectedAlternative: route.selectedAlternative,
          })}
          className="inline-flex min-h-10 items-center gap-1.5 justify-self-start rounded text-sm font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue"
        >
          <Maximize2 aria-hidden="true" className="size-4" />
          Büyük haritada aç
        </a>
      )}
    </div>
  );

  if (compact) return <div className="grid gap-4">{controls}{result}</div>;

  const summary = activeItinerary && getItinerarySummary(activeItinerary);
  const hasRouteActions = canStartJourney || canSaveOffline;
  const headerButton = `grid ${mobileSearchOpen ? 'size-9' : 'size-8 md:size-9'} shrink-0 cursor-pointer place-items-center rounded-lg text-brand-dark-blue hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-brand-soft-blue`;

  return (
    <div ref={screenRef} className="relative h-full w-full" style={{ '--transit-navigation-offset': `${navigationOffset}px` } as CSSProperties}>
      <div className={styles.overlay}>
        <div ref={searchRef} className={styles.search}>
          <div className={mobileSearchOpen ? undefined : 'flex items-center justify-between gap-1.5 md:block'}>
            <section aria-label="Rota planlayıcı" className={`pointer-events-auto grid gap-2 rounded-2xl border border-gray-200 bg-white shadow-lg ${mobileSearchOpen ? 'p-3' : 'shrink-0 p-1 md:p-3'}`}>
              <div className="flex items-center gap-1.5">
                <Link href="/" className={headerButton} aria-label="Ana sayfaya dön" title="Ana sayfaya dön">
                  <ArrowLeft aria-hidden="true" className="size-5" />
                </Link>
                <h1 className={`leading-tight font-bold whitespace-nowrap text-brand-dark-blue ${mobileSearchOpen ? 'text-lg' : 'text-[13px] md:text-lg'}`}>Yol Tarifi</h1>
                {sourceNotice && (
                  <details className={`relative ml-auto ${mobileSearchOpen ? '' : 'hidden md:block'}`}>
                    <summary aria-label="Veri kaynakları" title="Veri kaynakları" className={`${headerButton} list-none [&::-webkit-details-marker]:hidden`}>
                      <Info aria-hidden="true" className="size-5" />
                    </summary>
                    <div className="absolute top-full right-0 z-40 w-[min(18rem,76vw)]">{sourceNotice}</div>
                  </details>
                )}
                <button
                  type="button"
                  aria-label={mobileSearchOpen ? 'Yol tarifi alanını kapat' : 'Yol tarifi alanını aç'}
                  aria-expanded={mobileSearchOpen}
                  aria-controls={searchId}
                  title={mobileSearchOpen ? 'Yol tarifi alanını kapat' : 'Yol tarifi alanını aç'}
                  onClick={() => setMobileSearchOpen((current) => !current)}
                  className={`${headerButton} ${sourceNotice && mobileSearchOpen ? '' : 'ml-auto'} md:hidden`}
                >
                  <ChevronUp aria-hidden="true" className={mobileSearchOpen ? 'size-5' : 'size-4 rotate-180'} />
                </button>
              </div>
              <div id={searchId} className={`${mobileSearchOpen ? 'grid' : 'hidden md:grid'} gap-2`}>{controls}</div>
            </section>
            {!mobileSearchOpen && <div ref={setMobileLayerSlot} className="shrink-0 md:hidden" />}
          </div>
          <div ref={shortcutControls} className="mt-2 flex w-fit max-w-full flex-wrap items-center gap-1.5">
            <TransitSavedShortcuts saved={saved} ready={ready} authLoading={authLoading} onShortcut={useShortcut} onShowSaved={() => {
              savedTrigger.current = 'stops';
              openSavedPanel({ kind: 'stops' });
            }} />
            {hasOfflineRoute && (
              <a href={offlineTransitRouteUrl} className="pointer-events-auto inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-brand-dark-blue shadow-sm hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue sm:text-sm">
                <WifiOff aria-hidden="true" className="size-4 shrink-0" />
                Çevrimdışı rota
              </a>
            )}
          </div>
        </div>
        <section ref={resultsRef} aria-label={showRouteResult ? 'Rota sonucu' : undefined} className={`${styles.results} ${showRouteResult ? (hasRouteActions ? styles.withJourneyStart : '') : styles.singleResult} rounded-2xl border border-gray-200 bg-white shadow-lg`}>
          {savedPanel && (
            <TransitSavedPanel
              panel={savedPanel}
              saved={saved}
              ready={ready}
              error={error}
              isAccount={isAccount}
              isSaving={isSaving}
              onRetry={retry}
              locationField={savedPanel.kind === 'place' && (
                <TransitLocationField
                  key={savedPanel.shortcut}
                  role="destination"
                  label={savedPanel.shortcut === 'home' ? 'Ev adresi' : 'İş adresi'}
                  {...shortcutLocation}
                  allowCurrentLocation={false}
                  dispatch={editShortcut}
                />
              )}
              canSave={Boolean(shortcutLocation.value)}
              message={savedMessage}
              onClose={closeSaved}
              onSavePlace={saveShortcut}
              onEditPlace={editSavedPlace}
              onRemovePlace={removeSavedPlace}
              onStopSelected={routeToSaved}
              onRemoveStop={removeSavedStop}
            />
          )}
          {!savedPanel && nearbyAnchor && (
            <TransitNearbyDepartures
              key={`${nearbyAnchor.latitude},${nearbyAnchor.longitude},${nearbyAnchor.name}`}
              anchor={nearbyAnchor}
              onClose={closeNearby}
              favoriteStopIds={favoriteStopIds}
              favoritesDisabled={!ready || isSaving}
              onToggleFavoriteStop={toggleFavoriteStop}
            />
          )}
          {!savedPanel && !nearbyAnchor && journeyStep && (
            <TransitJourneyPanel {...journeyStep} status={journey.status} onBack={journey.back} onAdvance={journey.advance} onStop={stopJourney} />
          )}
          {showRouteResult && summary && (
            <div className={`grid gap-2 p-3 ${hasRouteActions ? '' : 'md:hidden'}`}>
              <div className="flex items-center justify-between gap-2 md:hidden">
                <div className="min-w-0 text-sm text-gray-700">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <strong className="text-base text-brand-dark-blue">{summary.duration}</strong>
                    <span className="whitespace-nowrap tabular-nums">{summary.departureTime} → {summary.arrivalTime}</span>
                  </p>
                  <p className="text-xs">{summary.walking} · {summary.transfers}</p>
                </div>
                <button
                  ref={detailsToggle}
                  type="button"
                  aria-expanded={detailsOpen}
                  aria-controls={detailsId}
                  onClick={() => setDetailsOpen((current) => !current)}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg bg-brand-light-blue/40 px-2.5 text-sm font-semibold text-brand-dark-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
                >
                  Adımlar <ChevronUp aria-hidden="true" className={`size-4 ${detailsOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
              {arrivalSummary && <div className="md:hidden">{arrivalSummary}</div>}
              {hasRouteActions && (
                <div className="flex gap-2">
                  {canStartJourney && (
                    <button ref={journeyStartButton} type="button" onClick={startJourney}
                      className="inline-flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-soft-blue px-2 text-center text-xs leading-tight font-bold text-white hover:bg-brand-dark-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue sm:text-sm">
                      <Navigation aria-hidden="true" className="size-4 shrink-0" /> Yolculuğu Başlat
                    </button>
                  )}
                  {offlineSaveButton}
                </div>
              )}
              {offlineSaveFeedback}
            </div>
          )}
          {showRouteResult && result && (
            <div id={detailsId} className={`${detailsOpen ? 'block' : 'hidden'} min-h-0 overflow-y-auto overscroll-contain p-3 pt-0 md:block md:pt-3`}>
              {result}
            </div>
          )}
        </section>
      </div>
      <TransitExploreMap
        accessToken={mapboxAccessToken}
        itinerary={googleWalking ? null : activeItinerary}
        selectedStep={journeyStep ? journeyStep.stepIndex : route.kind === 'success' ? route.selectedStep : null}
        journeyPosition={journey.position}
        onSelectDestination={selectMapDestination}
        onOpenNearby={openNearby}
        nearbyButtonRef={nearbyButton}
        mapInsets={insets}
        layerControlsTarget={!mobileSearchOpen && insets.top > 0 ? mobileLayerSlot : null}
      />
    </div>
  );
}

export default function TransitPlanner({ variant, fixedDestination, initialState, mapboxAccessToken, sourceNotice }: TransitPlannerProps) {
  const accountId = useAppSelector((state) => variant === 'full' && state.user.isAuthenticated ? state.user.user?.id : null);
  if (variant === 'detail' && !isPlannerLocation(fixedDestination)) return null;
  const destinationKey = fixedDestination
    ? JSON.stringify([fixedDestination.latitude, fixedDestination.longitude, fixedDestination.name])
    : undefined;
  return <PlannerControls key={JSON.stringify([destinationKey, accountId])} variant={variant} fixedDestination={fixedDestination} initialState={initialState} mapboxAccessToken={mapboxAccessToken} sourceNotice={sourceNotice} />;
}
