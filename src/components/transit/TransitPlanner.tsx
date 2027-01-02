'use client';

import type { InitialService } from '@/lib/maps/iett-link';
import type { VenueCity } from '@/lib/workplaces';
import { insideIstanbulMap } from '@/app/harita/ortakoy/istanbul';
import MapFeedback from './MapFeedback';
import WalkReportDialog from './WalkReportDialog';
import { plannerMaps } from './map-device';
import type { CityPreview } from '@/lib/transit/city-preview';
import type { DirectoryLayer } from './useDirectoryLayers';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Suspense, useCallback, useEffect, useId, useMemo, useReducer, useRef, useState, type CSSProperties, type Dispatch, type ReactNode } from 'react';
import { ArrowLeft, ArrowLeftRight, ChevronUp, Download, Info, ListChecks, MapPinned, Maximize2, Navigation, Route, WifiOff, X } from 'lucide-react';
import { emitTransitActivity } from '@/lib/activityEvent';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { requestTransitRoutes, TransitRouteError } from '@/lib/transit/client';
import { isMobility, mobilityArea, mobilityLevel, sidewalkGaps } from '@/lib/transit/mobility';
import { inArea } from '@/lib/transit/walk-access';
import MobilityNotice, { PreviewChoices } from './MobilityNotice';
import type { Coordinate, TransitItinerary as TransitRouteItinerary } from '@/lib/transit/contracts';
import { hasDutyPharmacyCoordinates, nearestDutyPharmacies, type DutyPharmacy } from '@/lib/transit/duty-pharmacies';
import { dutyPharmaciesQueryKey, fetchDutyPharmacies } from '@/lib/transit/duty-pharmacies-client';
import type { TransitPilotMode } from '@/lib/transit/pilot-data';
import { offlineTransitRouteUrl, saveOfflineTransitRoute } from '@/lib/transit/offline-route';
import {
  createPlannerState,
  getCurrentDepartureAt,
  getCurrentLocationButtonVisibility,
  getItinerarySummary,
  getTransitCoverageNotice,
  isPlannerLocation,
  reducePlanner,
  type PlannerAction,
  type PlannerLookup,
  type PlannerRoute,
} from '@/lib/transit/presentation';
import { buildTransitPlannerUrl, type InitialPlannerState, type PlannerLocation } from '@/lib/transit/share-url';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';
import type { SavedTransitStop, TransitShortcut } from '@/lib/transit/saved-transit';
import { useAppSelector } from '@/store/hooks';
import HomeLogoLink from '../ui/HomeLogoLink';
import ScreenTips from '../ui/ScreenTips';
import type { TipTarget } from '@/lib/screenTips';
import { MapFiltersPreview } from './TransitMapMenu';
import { CookiePreferencesButton, openCookiePreferences, useCookieConsent } from '../ui/CookieBanner';
import TransitAlternatives from './TransitAlternatives';
import TransitItinerary from './TransitItinerary';
import TransitJourneyPanel from './TransitJourneyPanel';
import TransitLocationField from './TransitLocationField';
import TransitOriginLocationDialog from './TransitOriginLocationDialog';
import TransitNearbyDepartures from './TransitNearbyDepartures';
import TransitPharmacyPanel from './TransitPharmacyPanel';
import TransitPlannerOptions from './TransitPlannerOptions';
import TransitPlannerStatus from './TransitPlannerStatus';
import TransitRouteFare from './TransitRouteFare';
import { buildTransitMapModel } from '@/lib/transit/map-model';
const SimpleDirectionsMap = dynamic(() => import('./DirectionsMap').then(m => m.SimpleDirectionsMap), {ssr: false});
import TransitSavedShortcuts, { TransitSavedPanel, type TransitSavedPanelView } from './TransitSavedShortcuts';
import TransitSummary from './TransitSummary';
import { useHasOfflineTransitRoute } from './useHasOfflineTransitRoute';
import { useTransitJourney } from './useTransitJourney';
import { useJourneyWalk, usePlannedWalks } from './useJourneyWalk';
import { useWalkElevation, WalkElevationPanel } from './WalkElevationPanel';
import { useWalkAccess, WalkAccessPanel } from './WalkAccessPanel';
import { liveGuidance } from '@/lib/transit/live-guidance';
import { useTransitLiveJourneyShare } from './useTransitLiveJourneyShare';
import { type MetroStationOption, useTransitLocationLookup } from './useTransitLocationLookup';
import { useSavedTransit } from './useSavedTransit';
import { TRANSIT_MAP_DESKTOP_QUERY, type TransitExplorePoint, type TransitMapInsets, type TransitMapPosition } from './transit-explore-map';
import styles from './TransitPlanner.module.css';

const TransitExploreMap = dynamic(() => import('./TransitExploreMap'), {
  ssr: false,
  loading: () => <p role="status" className="absolute inset-0 grid place-items-center text-sm text-gray-600">Harita yükleniyor…</p>,
});

const emptyInsets = { top: 0, right: 0, bottom: 0, left: 0 } satisfies TransitMapInsets;
const idleLookup = { kind: 'idle' } satisfies PlannerLookup;
const emptyPharmacies: DutyPharmacy[] = [];

type PharmacyProximity =
  | { status: 'idle' | 'locating' }
  | { status: 'error'; message: string }
  | { status: 'ready'; position: TransitMapPosition; receivedAt: number };

type OfflineSaveState = { itinerary: TransitRouteItinerary; status: 'saving' | 'saved' | 'error' };
const offlineSaveMessages = {
  saving: 'Çevrimdışı rota kaydediliyor.',
  saved: 'Rota bu cihaza kaydedildi.',
  error: 'Rota kaydedilemedi. Tekrar deneyin.',
};

export interface TransitPlannerProps {
  variant: 'full' | 'home' | 'detail';
  fixedDestination?: PlannerLocation;
  initialState?: InitialPlannerState;
  initialLocateOrigin?: boolean;
  initialShortcut?: TransitShortcut;
  initialPharmaciesOpen?: boolean;
  initialToiletsOpen?: boolean;
  initialFuelOpen?: boolean;
  initialDirectory?: DirectoryLayer;
  initialVenueCity?: VenueCity;
  initialParkingOpen?: boolean;
  initialService?: InitialService;
  istanbulMap?: boolean;
  centerOnOpen?: boolean;
  mapboxAccessToken?: string;
  pilotModes?: readonly TransitPilotMode[] | Promise<readonly TransitPilotMode[]>;
  sourceNotice?: ReactNode;
}

function useRouteRequest(route: PlannerRoute, dispatch: Dispatch<PlannerAction>, googleMap: boolean | undefined,
  onFallback: () => void, chooseGoogle: (value: boolean) => void) {
  const request = route.kind === 'loading' ? route : null;
  useEffect(() => {
    if (!request || googleMap === undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { id, origin, destination, preference, travelMode } = request;

    // A deferred start lets the development effect replay cancel the first setup before it sends a request.
    queueMicrotask(async () => {
      if (signal.aborted) return;
      emitTransitActivity('route_search');
      const departureAt = request.departureAt ? new Date(request.departureAt) : new Date();
      if (isMobility(preference) && !inArea([[origin.latitude, origin.longitude],
        [destination.latitude, destination.longitude]], mobilityArea)) {
        dispatch({ type: 'route-failed', id,
          message: 'Bu tercih İstanbul’un 39 ilçesinde kullanılabilir. Başlangıç ve hedefi İstanbul’da seçin.' });
        return;
      }
      try {
        const { itineraries, metadata } = await requestTransitRoutes({
          origin: [origin.latitude, origin.longitude],
          destination: [destination.latitude, destination.longitude],
          departureAt,
          preference,
          travelMode,
        }, signal, googleMap);
        if (signal.aborted) return;
        if (googleMap && metadata.dataVersion === 'mapbox-directions') onFallback();
        // Switch the embedded renderer in the same update as the route. The
        // user stays on this page and both endpoints remain in the planner.
        if (googleMap && itineraries.some(i => i.metadata.dataVersion.startsWith('google-'))) chooseGoogle(true);
        dispatch({
          type: 'route-succeeded', id, departureAt: departureAt.toISOString(), alternatives: itineraries,
          providerCoverage: metadata.providerCoverage,
        });
      } catch (error) {
        if (!signal.aborted) dispatch({
          type: 'route-failed',
          id,
          message: travelMode === 'metro' && error instanceof TransitRouteError && error.code === 'DATA_UNAVAILABLE'
            ? 'Metro seferleri şu anda sorgulanamıyor. Biraz sonra tekrar deneyin.'
            : isMobility(preference) && error instanceof TransitRouteError && error.code === 'NO_ROUTE'
            ? 'Bu tercihle kesintisiz bir yol bulunamadı. Başlangıç veya hedefi yakındaki bir yaya yoluna taşıyıp tekrar deneyin.'
            : travelMode === 'metro' && error instanceof TransitRouteError && error.code === 'NO_ROUTE'
            ? 'Bu konum ve saat için metro rotası bulunamadı. Diğer hatlar için “Tümü” seçeneğini deneyin.'
            : error instanceof TransitRouteError ? error.message : new TransitRouteError('DATA_UNAVAILABLE').message,
        });
      }
    });
    return () => controller.abort();
  }, [dispatch, request, googleMap, onFallback, chooseGoogle]);

  useEffect(() => {
    if (route.kind === 'success') emitTransitActivity('route_result');
  }, [route.kind]);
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

function PlannerControls({
  variant, initialService, istanbulMap = false, centerOnOpen = false, fixedDestination, initialState, initialLocateOrigin, initialShortcut, initialPharmaciesOpen,
  initialToiletsOpen, initialFuelOpen, initialParkingOpen, initialDirectory, initialVenueCity, mapboxAccessToken, pilotModes, sourceNotice,
}: TransitPlannerProps) {
  const compact = variant !== 'full';
  const startWithParking = !compact && !initialShortcut && initialParkingOpen === true;
  const startWithFuel = !compact && !initialShortcut && initialFuelOpen === true;
  const startWithToilets = !compact && !initialShortcut && initialToiletsOpen === true;
  const initialRouteDepartureAt = !compact && !initialShortcut && initialState?.origin && initialState.destination
    ? initialState.departureAt : undefined;
  const [state, dispatch] = useReducer(
    reducePlanner, { initialState, fixedDestination, initialRouteDepartureAt },
    ({ initialState, fixedDestination, initialRouteDepartureAt }) => {
      const planner = createPlannerState({ ...initialState, arrivalAt: undefined }, fixedDestination);
      return initialRouteDepartureAt
        ? reducePlanner(planner, { type: 'submit-route', departureAt: initialRouteDepartureAt })
        : planner;
    },
  );
  const { origin, destination, destinationLocked, preference, travelMode, route } = state;
  const sharedWalkingEndpoints = initialRouteDepartureAt && travelMode === 'walking'
    && origin.value && destination.value && origin.value === initialState?.origin && destination.value === initialState.destination
    ? { origin: origin.value, destination: destination.value } : undefined;
  const consent = useCookieConsent();
  const mapAllowed = consent === 'accepted';
  const startWithPharmacies = !compact && !initialShortcut && initialPharmaciesOpen === true;
  const { screenRef, searchRef, resultsRef, insets, navigationOffset } = useMapOverlayInsets(!compact);
  const [plannerRequested, setMobilePlannerOpen] = useState(() => !initialShortcut && !startWithPharmacies && !initialDirectory);
  const [editingItinerary, setEditingItinerary] = useState<TransitRouteItinerary | null>(null);
  const [tipPreview, setTipPreview] = useState<TipTarget>();
  const [mapMenuSlot, setMapMenuSlot] = useState<HTMLDivElement | null>(null);
  const [hiddenMobileItinerary, setHiddenMobileItinerary] = useState<TransitRouteItinerary | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [nearbyAnchor, setNearbyAnchor] = useState<PlannerLocation | null>(null);
  const [pharmacyView, setPharmacyView] = useState<'closed' | 'list' | 'map'>(
    () => startWithPharmacies ? 'list' : 'closed',
  );
  const [pharmacyFocus, setPharmacyFocus] = useState<TransitMapPosition | null>(null);
  const [pharmacyProximity, setPharmacyProximity] = useState<PharmacyProximity>({ status: 'idle' });
  const pharmacyLocationRequest = useRef(0);
  const pharmacyVisible = !compact && pharmacyView !== 'closed';
  const showPharmacyList = pharmacyView === 'list';
  const pharmacyQuery = useQuery({
    queryKey: dutyPharmaciesQueryKey, queryFn: fetchDutyPharmacies, enabled: pharmacyVisible,
    retry: false, networkMode: 'always', refetchInterval: pharmacyVisible ? 60_000 : false,
  });
  const pharmacies = pharmacyVisible && !pharmacyQuery.isError ? pharmacyQuery.data?.pharmacies ?? emptyPharmacies : emptyPharmacies;
  const nearbyPharmacies = useMemo(() => {
    if (pharmacyProximity.status !== 'ready') return null;
    const { latitude, longitude } = pharmacyProximity.position;
    const nearest = nearestDutyPharmacies(pharmacies, [latitude, longitude]);
    return {
      pharmacies: nearest.map(({ pharmacy }) => pharmacy),
      distances: new Map(nearest.map(({ pharmacy, distance }) => [pharmacy.id, distance])),
    };
  }, [pharmacies, pharmacyProximity]);
  const visiblePharmacies = nearbyPharmacies?.pharmacies ?? pharmacies;
  const pharmacyPoints = useMemo(() => visiblePharmacies.filter(hasDutyPharmacyCoordinates).map((pharmacy) => ({
    id: pharmacy.id, name: pharmacy.name, latitude: pharmacy.latitude, longitude: pharmacy.longitude, pharmacy,
  })), [visiblePharmacies]);
  useEffect(() => {
    if (!showPharmacyList) return;
    return () => { pharmacyLocationRequest.current += 1; };
  }, [showPharmacyList]);
  const [savedPanel, setSavedPanel] = useState<TransitSavedPanelView | null>(() => (
    initialShortcut ? { kind: 'place', shortcut: initialShortcut } : null
  ));
  const [savedMessage, setSavedMessage] = useState('');
  const [offlineSave, setOfflineSave] = useState<OfflineSaveState | null>(null);
  const hasOfflineRoute = useHasOfflineTransitRoute();
  const [{ destination: shortcutLocation }, editShortcut] = useReducer(reducePlanner, {}, createPlannerState);
  const { saved, ready, authLoading, error, isAccount, isSaving, retry, setPlace, removeStop } = useSavedTransit(!compact);
  const detailsId = useId();
  const detailsToggle = useRef<HTMLButtonElement>(null);
  const nearbyButton = useRef<HTMLButtonElement>(null);
  const mapMenuButton = useRef<HTMLButtonElement>(null);
  const journeyStartButton = useRef<HTMLButtonElement>(null);
  const shortcutControls = useRef<HTMLDivElement>(null);
  const savedTrigger = useRef<TransitShortcut | 'stops'>(initialShortcut ?? 'stops');
  const activeSavedPanel = useRef<TransitSavedPanelView | null>(null);
  useEffect(() => { activeSavedPanel.current = savedPanel; }, [savedPanel]);
  const metro = useQuery({
    queryKey: ['transit-metro-stations'],
    enabled: travelMode === 'metro',
    queryFn: async ({ signal }): Promise<MetroStationOption[]> => {
      const response = await fetch('/api/transit/metro-stations', { signal });
      if (!response.ok) throw Error('Metro istasyonları alınamadı');
      return (await response.json()).stations;
    },
    staleTime: 60_000, retry: 1, retryDelay: 2_200,
  });
  const stations = travelMode === 'metro' ? metro.data : undefined;
  useTransitLocationLookup('origin', origin.lookup, dispatch, false, istanbulMap, stations);
  useTransitLocationLookup('destination', destination.lookup, dispatch, !compact, istanbulMap, stations);
  useTransitLocationLookup('destination', savedPanel?.kind === 'place' ? shortcutLocation.lookup : idleLookup, editShortcut, false, istanbulMap);
  const [fallback, setFallback] = useState(false);
  const [hasGoogle, setHasGoogle] = useState(false);
  // A manual basemap change stays local to this planner session.
  const [selectedGoogle, setSelectedGoogle] = useState<boolean>(plannerMaps[0].google);
  const [switchRequest, setSwitchRequest] = useState<{
    route: PlannerRoute; preview?: CityPreview; returning?: boolean; message?: string;
  } | null>(null);
  const [googleFailed, setGoogleFailed] = useState(false);
  const chooseGoogle = useCallback((enabled: boolean) => {
    setSwitchRequest(null);
    setSelectedGoogle(enabled);
    setGoogleFailed(false);
    if (enabled) setFallback(false);
  }, []);
  const onGoogleUnavailable = useCallback(() => {
    setSwitchRequest(null);
    setFallback(true);
    setGoogleFailed(true);
    setSelectedGoogle(false);
  }, []);
  useEffect(() => {
    if (!googleFailed) return;
    const timer = setTimeout(() => setGoogleFailed(false), 5500);
    return () => clearTimeout(timer);
  }, [googleFailed]);
  const onGoogleReady = useCallback(() => setHasGoogle(true), []);
  const [classicMap, setClassicMap] = useState(false);
  const leaveCity = useCallback(() => setClassicMap(true), []);
  const inCity = istanbulMap && !compact && !classicMap && (!initialVenueCity || initialVenueCity === 'istanbul') &&
    [origin.value, destination.value].every(point => !point || insideIstanbulMap(point));
  // A 3D preview is scoped to this exact selection. Leave the original
  // result untouched for the return trip, including the highlighted step.
  const currentSwitch = inCity && mapAllowed && !fallback && switchRequest?.route === route ? switchRequest : null;
  const cityPreview = currentSwitch?.returning ? undefined : currentSwitch?.preview;
  const restorePreview = useCallback(() => {
    setGoogleFailed(true);
    setSwitchRequest(request => request?.preview ? { ...request, returning: false } : request);
  }, []);
  useEffect(() => {
    if (!currentSwitch?.message) return;
    const timer = setTimeout(() => setSwitchRequest(request => request === currentSwitch ? null : request), 6500);
    return () => clearTimeout(timer);
  }, [currentSwitch]);
  const useGoogle = mapAllowed && !cityPreview && (!inCity || selectedGoogle) && !fallback;
  const compareTransit = travelMode === 'transit' || travelMode === 'metro' || travelMode === 'minibus';
  // Standard walking directions use the displayed Google map. Mobility
  // routing still requires locally reviewed pedestrian evidence.
  const googleWalking = useGoogle && travelMode === 'walking' && !isMobility(preference);
  const requestGoogleRoute = mapAllowed && !fallback && (compareTransit || !inCity || googleWalking);
  // Transit schedules can load alongside tiles. A slow first paint should not
  // discard a metro route before the embedded renderer finishes starting.
  const waitingForMap = useGoogle && requestGoogleRoute && !compareTransit && !inCity && !hasGoogle;
  useEffect(() => {
    if (!waitingForMap || route.kind !== 'loading') return;
    // Slow or blocked tiles must not hold up a submitted route indefinitely.
    const timer = window.setTimeout(onGoogleUnavailable, 4500);
    return () => window.clearTimeout(timer);
  }, [waitingForMap, route.kind, onGoogleUnavailable]);
  useRouteRequest(route, dispatch, consent === undefined || waitingForMap ? undefined : requestGoogleRoute,
    onGoogleUnavailable, chooseGoogle);

  const currentLocationButtons = getCurrentLocationButtonVisibility(variant, origin, destination);
  const canCalculate = Boolean(origin.value && destination.value);
  const selection = route.kind === 'success' ? route.alternatives[route.selectedAlternative] : null;
  const activeItinerary = cityPreview ? null : selection;
  const gaps = sidewalkGaps(activeItinerary);
  const level = mobilityLevel(activeItinerary);
  const needsPreview = level !== undefined && level !== 'verified';
  const routeFare = activeItinerary?.steps.some((step) => step.kind === 'ride') ? activeItinerary.fare : undefined;
  const googleRoute = activeItinerary?.metadata.dataVersion.startsWith('google-') ?? false;
  const mapboxRoute = activeItinerary?.metadata.dataVersion === 'mapbox-directions';
  const compactModel = useMemo(() => compact && route.kind === 'success' && activeItinerary
    ? buildTransitMapModel(activeItinerary, route.selectedStep) : null, [compact, route, activeItinerary]);
  useEffect(() => {
    if (useGoogle || cityPreview || route.kind !== 'success') return;
    // Keep a selected local journey intact, including its active step. Never
    // carry provider-only alternatives over to the other basemap.
    dispatch({ type: 'leave-google', departureAt: getCurrentDepartureAt(), browsing: !fallback && mapAllowed });
  }, [useGoogle, cityPreview, route.kind, fallback, mapAllowed]);
  const requestRemainingRoute = useCallback(async (remainingOrigin: Coordinate, signal: AbortSignal) => {
    if (!destination.value) throw new TransitRouteError('INVALID_REQUEST');
    const { itineraries } = await requestTransitRoutes({
      origin: remainingOrigin,
      destination: [destination.value.latitude, destination.value.longitude],
      departureAt: new Date(),
      preference,
      travelMode,
    }, signal, googleRoute && useGoogle);
    const remaining = itineraries[0];
    const remainingLevel = mobilityLevel(remaining);
    if (!remaining || (remainingLevel && remainingLevel !== 'verified'))
      throw new TransitRouteError('NO_ROUTE');
    return remaining;
  }, [destination.value, preference, travelMode, googleRoute, useGoogle]);
  const journey = useTransitJourney(compact || needsPreview ? null : activeItinerary, requestRemainingRoute);
  const providerRoute = googleRoute || mapboxRoute;
  const journeyShare = useTransitLiveJourneyShare(providerRoute ? null : journey.shareSource, journey.getShareSnapshot);
  const journeyStep = journey.description;
  function switchBasemap(google: boolean) {
    if (google && cityPreview) {
      // Keep the local view available if the Google SDK or its quota fails on return.
      setGoogleFailed(false);
      setSwitchRequest({ route, preview: cityPreview, returning: true });
      return;
    }
    if (google || !googleRoute || travelMode === 'walking') {
      chooseGoogle(google);
      return;
    }
    if (journeyStep || needsPreview || !origin.value || !destination.value || !activeItinerary) {
      setSwitchRequest({ route, message: journeyStep
        ? 'Yönlendirme kesilmesin diye bu yolculuk Google Maps’te devam ediyor.'
        : 'Bu rotanın doğrulanmış 3B karşılığı yok. Google Maps açık kaldı.' });
      return;
    }
    const pending = { route, message: '3B güzergâh hazırlanıyor…' };
    setSwitchRequest(pending);
    const start = origin.value;
    const end = destination.value;
    void import('@/lib/transit/city-preview')
      .then(({ matchingCityPreview }) => matchingCityPreview(start, end, activeItinerary))
      .catch(() => null)
      .then(preview => {
        // A late import must never replace a new search, step or journey.
        setSwitchRequest(current => current !== pending ? current : preview ? { route, preview }
          : { route, message: 'Bu güzergâhın 3B verisi yok. Rotan Google Maps’te açık kaldı.' });
      });
  }
  const [overview, setOverview] = useState(false);
  const stepIndex = journeyStep?.stepIndex ?? null;
  const currentStep = stepIndex === null ? undefined : journey.itinerary?.steps[stepIndex];
  const itinerary = journey.itinerary ?? activeItinerary;
  const canDrawWalks = !compact && mapAllowed && !waitingForMap;
  const googleWalks = useGoogle && (googleRoute || !inCity) && !mapboxRoute;
  const plannedWalks = usePlannedWalks(canDrawWalks ? itinerary : null, googleWalks);
  const walk = useJourneyWalk(canDrawWalks ? currentStep : undefined, journey.position, googleWalks, plannedWalks);
  const cue = liveGuidance(journey.stage, journey.progress, journey.position, journey.target, walk, journey.nextStage);
  const previewTurn = walk && walk.index !== walk.liveIndex;
  const path = walk?.path;
  const mapItinerary = useMemo(() => {
    if (!itinerary || (!path && !plannedWalks)) return itinerary;
    // Keep the original fare, offline itinerary and shared journey independent of map guidance.
    const steps = itinerary.steps.map((step, i) => {
      if (step.kind !== 'walk') return step;
      const street = i === stepIndex && path ? path : plannedWalks?.get(step);
      return street ? { ...step, geometry: street.coordinates, geometryQuality: 'exact' as const, distanceMeters: street.meters } : step;
    });
    return { ...itinerary, steps };
  }, [itinerary, path, stepIndex, plannedWalks]);
  const elevation = useWalkElevation(canDrawWalks ? mapItinerary : null);
  const showRouteResult = !nearbyAnchor && !journeyStep && !savedPanel && !showPharmacyList;
  const mobilePlannerOpen = plannerRequested && (!selection || editingItinerary === selection);
  const showMobileRouteResult = Boolean(showRouteResult && !mobilePlannerOpen && selection && hiddenMobileItinerary !== selection);
  const walkAccess = useWalkAccess(elevation, showRouteResult && route.kind === 'success' &&
    (showMobileRouteResult || insets.left > 0), overview ? null : stepIndex, level === 'verified');
  const reportedLeg = walkAccess.reporting && activeItinerary?.steps[walkAccess.reporting.step];
  const previewOnly = needsPreview || (level === 'verified' && mobilityLevel(activeItinerary, walkAccess.items) !== 'verified');
  const canStartJourney = !previewOnly && Boolean(activeItinerary?.steps.length);
  const canSaveOffline = canStartJourney && !googleRoute && !mapboxRoute && Boolean(origin.value && destination.value);
  const offlineSaveStatus = offlineSave?.itinerary === activeItinerary && (offlineSave.status !== 'saved' || hasOfflineRoute)
    ? offlineSave.status
    : undefined;
  const fieldLayout = !compact ? 'gap-1.5'
    : destinationLocked ? 'gap-3 sm:grid-cols-2' : 'gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]';

  const openPlannerForDestination = useCallback(() => {
    setSavedPanel(null);
    setNearbyAnchor(null);
    setDetailsOpen(false);
    setPharmacyFocus(null);
    setPharmacyView((current) => current === 'list' ? 'map' : current);
    setMobilePlannerOpen(true);
  }, []);

  const routeToPharmacy = useCallback((pharmacy: DutyPharmacy) => {
    if (!hasDutyPharmacyCoordinates(pharmacy) || !coordinatesInRouteSearchArea(pharmacy.latitude, pharmacy.longitude)) return;
    const currentLocation = pharmacyProximity.status === 'ready' && Date.now() - pharmacyProximity.receivedAt < 60_000
      ? { name: 'Konumum', latitude: pharmacyProximity.position.latitude, longitude: pharmacyProximity.position.longitude }
      : undefined;
    openPlannerForDestination();
    dispatch({
      type: 'route-to-pharmacy', currentLocation, departureAt: getCurrentDepartureAt(),
      destination: { name: pharmacy.name, latitude: pharmacy.latitude, longitude: pharmacy.longitude },
    });
  }, [openPlannerForDestination, pharmacyProximity]);

  const selectMapDestination = useCallback(({ name, latitude, longitude, pharmacy }: TransitExplorePoint) => {
    if (pharmacy) {
      routeToPharmacy(pharmacy);
      return;
    }
    if (origin.value) dispatch({ type: 'route-to-saved', destination: { name, latitude, longitude }, departureAt: getCurrentDepartureAt() });
    else dispatch({ type: 'select-map-point', role: 'destination', value: { name, latitude, longitude } });
    setNearbyAnchor(null);
    setSavedPanel(null);
    setPharmacyView((current) => current === 'list' ? 'map' : current);
    setMobilePlannerOpen(true);
  }, [routeToPharmacy, origin.value]);

  const openNearby = useCallback((anchor: PlannerLocation) => {
    setSavedPanel(null);
    setPharmacyView((current) => current === 'list' ? 'map' : current);
    setNearbyAnchor(anchor);
    setMobilePlannerOpen(false);
  }, []);

  function routeToSaved(destination: PlannerLocation) {
    openPlannerForDestination();
    dispatch({ type: 'route-to-saved', destination, departureAt: getCurrentDepartureAt() });
  }

  function openSavedPanel(panel: TransitSavedPanelView) {
    setSavedMessage('');
    setNearbyAnchor(null);
    setMobilePlannerOpen(false);
    setPharmacyView((current) => current === 'list' ? 'map' : current);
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
    setMobilePlannerOpen(true);
    requestAnimationFrame(() => {
      shortcutControls.current?.querySelector<HTMLButtonElement>(`[data-saved-shortcut="${savedTrigger.current}"]`)?.focus({ preventScroll: true });
    });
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

  function closeNearby() {
    setNearbyAnchor(null);
    const trigger = window.matchMedia(TRANSIT_MAP_DESKTOP_QUERY).matches ? nearbyButton : mapMenuButton;
    trigger.current?.focus({ preventScroll: true });
  }

  function closePharmacies() {
    clearNearbyPharmacies();
    setPharmacyView('closed');
    setPharmacyFocus(null);
    mapMenuButton.current?.focus({ preventScroll: true });
  }

  function togglePharmacies() {
    if (showPharmacyList) {
      closePharmacies();
      return;
    }
    setNearbyAnchor(null);
    setSavedPanel(null);
    setMobilePlannerOpen(false);
    setPharmacyProximity((current) => current.status === 'locating' ? { status: 'idle' } : current);
    setPharmacyView('list');
  }

  function clearNearbyPharmacies() {
    pharmacyLocationRequest.current += 1;
    setPharmacyProximity({ status: 'idle' });
  }

  function findNearbyPharmacies() {
    const request = ++pharmacyLocationRequest.current;
    if (!navigator.geolocation) {
      setPharmacyProximity({ status: 'error', message: 'Bu tarayıcı konum paylaşımını desteklemiyor.' });
      return;
    }
    setPharmacyProximity({ status: 'locating' });
    requestCurrentPosition(
      navigator.geolocation,
      ({ coords: { latitude, longitude, accuracy } }) => {
        setPharmacyProximity({ status: 'ready', position: { latitude, longitude, accuracy }, receivedAt: Date.now() });
        setPharmacyFocus({ latitude, longitude, accuracy: Math.max(3_000, accuracy) });
      },
      (error) => {
        setPharmacyProximity({ status: 'error', message: error.code === 1
          ? 'Konum izni verilmedi. Eczaneleri ad veya ilçeye göre arayabilirsin.'
          : 'Konum alınamadı. Tekrar deneyebilir veya bir ilçe arayabilirsin.' });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      () => request === pharmacyLocationRequest.current,
    );
  }

  function showPharmacyOnMap(pharmacy: DutyPharmacy) {
    if (!hasDutyPharmacyCoordinates(pharmacy)) return;
    if (!mapAllowed) {
      openCookiePreferences();
      return;
    }
    setPharmacyFocus({ latitude: pharmacy.latitude, longitude: pharmacy.longitude, accuracy: 0 });
    setPharmacyView('map');
    setHiddenMobileItinerary(selection);
    mapMenuButton.current?.focus({ preventScroll: true });
  }

  function toggleMobilePlanner() {
    setMobilePlannerOpen(!mobilePlannerOpen);
    if (!mobilePlannerOpen) {
      setEditingItinerary(selection);
      setNearbyAnchor(null);
      setSavedPanel(null);
      setPharmacyView((current) => current === 'list' ? 'map' : current);
    }
  }

  function closeMobilePlanner() {
    setMobilePlannerOpen(false);
    mapMenuButton.current?.focus({ preventScroll: true });
  }

  function closeMobileRouteResult() {
    setHiddenMobileItinerary(selection);
    mapMenuButton.current?.focus({ preventScroll: true });
  }

  function toggleMobileRouteResult() {
    if (showMobileRouteResult) {
      closeMobileRouteResult();
    } else {
      setMobilePlannerOpen(false);
      setHiddenMobileItinerary(null);
      setNearbyAnchor(null);
      setSavedPanel(null);
      setPharmacyView((current) => current === 'list' ? 'map' : current);
    }
  }

  function startJourney() {
    if (!canStartJourney) return;
    setSwitchRequest(null);
    setOverview(false);
    resultsRef.current?.scrollTo(0, 0);
    setMobilePlannerOpen(false);
    setPharmacyFocus(null);
    journey.start();
  }

  async function saveCurrentRouteOffline() {
    if (!canSaveOffline || !activeItinerary || !origin.value || !destination.value || offlineSave?.status === 'saving') return;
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
      resultsRef.current?.scrollTo(0, 0);
      setDetailsOpen(false);
      detailsToggle.current?.focus({ preventScroll: true });
    }
  }

  function submitRoute(type: 'submit-route' | 'retry-route') {
    setDetailsOpen(false);
    setNearbyAnchor(null);
    setSavedPanel(null);
    setPharmacyFocus(null);
    setPharmacyView((current) => current === 'list' ? 'map' : current);
    dispatch({ type, departureAt: getCurrentDepartureAt() });
  }

  const swapButton = !destinationLocked && (
    <button
      type="button"
      aria-label="Başlangıç ve hedefin yerini değiştir"
      disabled={!canCalculate}
      onClick={() => dispatch({ type: 'swap-locations' })}
      className={`min-h-10 justify-self-center place-items-center rounded-xl border border-gray-200 bg-white text-brand-soft-blue hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-40 ${compact ? 'hidden px-3 sm:mt-6 sm:grid' : 'grid size-10'}`}
    >
      <ArrowLeftRight aria-hidden="true" className="size-4" />
    </button>
  );

  const controls = (
    <>
      <div data-tip={compact ? undefined : 'locations'} className={`grid items-start ${fieldLayout}`}>
        <TransitLocationField
          role="origin"
          focusOnEntry={Boolean(!compact && initialState?.destination && !initialState.origin && !initialLocateOrigin
            && !initialShortcut && !initialPharmaciesOpen && !initialToiletsOpen && !initialFuelOpen && !initialParkingOpen && !initialDirectory)}
          {...origin}
          allowCurrentLocation={currentLocationButtons.origin}
          savedLocations={compact ? undefined : saved}
          dispatch={dispatch}
        />
        {compact && swapButton}
        <TransitLocationField
          role="destination"
          {...destination}
          distanceOrigin={!compact && origin.usesCurrentLocation ? origin.value ?? undefined : undefined}
          locked={destinationLocked}
          allowCurrentLocation={currentLocationButtons.destination}
          savedLocations={compact ? undefined : saved}
          sideAction={compact ? undefined : swapButton}
          dispatch={dispatch}
        />
      </div>
      <Suspense fallback={null}>
        <TransitPlannerOptions
          preview={tipPreview === 'options'}
          travelMode={travelMode}
          metroNotice={travelMode !== 'metro' ? undefined : !mapAllowed ? 'Ek metro rotaları için haritayı açın.' : stations?.length
            ? fallback ? 'Harita servisi kullanılamıyor. Yerel metro kapsamı sınırlı.' : 'Metro ve Marmaray bağlantıları bu sayfadaki haritada gösterilir.'
            : metro.isFetching ? 'Metro istasyonları yükleniyor…' : 'İstasyon listesi alınamadı. Adresle arayabilirsiniz.'}
          pilotModes={mapAllowed && !fallback && inCity ? ['minibus'] : pilotModes}
          onTravelModeChange={(value) => dispatch({ type: 'set-travel-mode', travelMode: value })}
          preference={preference}
          onPreferenceChange={(value) => dispatch({ type: 'set-preference', preference: value })}
        />
      </Suspense>
      <TransitPlannerStatus
        route={route}
        canCalculate={canCalculate}
        onCancel={() => dispatch({ type: 'cancel-route' })}
        onSubmit={() => submitRoute('submit-route')}
        onRetry={() => submitRoute('retry-route')}
      />
    </>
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

  const previewChoices = route.kind === 'success' && needsPreview && (
    <PreviewChoices alternatives={route.alternatives} selected={route.selectedAlternative}
      onSelect={(index) => dispatch({ type: 'select-alternative', index })} />
  );
  const result = route.kind === 'success' && activeItinerary && (
    <div className="grid gap-2">
      {compact && <><MobilityNotice itinerary={activeItinerary} />{previewChoices}</>}
      {previewOnly && !route.alternatives.some(i => i.metadata.unverifiedAccess) ? null : route.alternatives.length > 1 ? (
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
      {routeFare && <TransitRouteFare fare={routeFare} summaryClassName={compact ? '' : 'hidden md:block'} />}
      {compact && canSaveOffline && (
        <div className="grid justify-items-start gap-1">
          {offlineSaveButton}
          {offlineSaveFeedback}
        </div>
      )}
      {previewOnly && !activeItinerary.metadata.unverifiedAccess ? (
        <ul aria-label="Kaldırım bilgisi eksik bölümler" className="divide-y divide-gray-200 text-xs text-gray-700 empty:hidden">
          {gaps.map(gap => (
            <li key={gap.start} className="flex justify-between gap-2 py-1.5">
              <span>{gap.street}</span>
              <strong className="shrink-0 tabular-nums">{gap.meters} m</strong>
            </li>
          ))}
        </ul>
      ) : <TransitItinerary
        itinerary={activeItinerary}
        compact={compact}
        selectedStep={route.selectedStep}
        onSelectStep={!mapAllowed ? undefined : (index) => {
          dispatch({ type: 'select-step', index });
          collapseMobileDetails();
        }}
        providerCoverage={route.providerCoverage}
      />}
      {compact && !mapAllowed && <CookiePreferencesButton>Rota haritasını aç</CookiePreferencesButton>}
      {compact && origin.value && destination.value && (
        // The coordinate-bearing URL needs a document load for the planner's telemetry sanitization.
        <a
          href={buildTransitPlannerUrl({
            origin: origin.value,
            destination: destination.value,
            departureAt: route.departureAt,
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

  if (compact) return (
    <div className="grid gap-4">
      {controls}
      {result}
      {mapAllowed && (route.kind === 'loading' || route.kind === 'success') && (
        <div className="h-60 min-w-0 sm:h-72">
          <SimpleDirectionsMap model={compactModel} accessToken={mapboxAccessToken} google={useGoogle && !mapboxRoute}
            googleGeometry={googleRoute} onGoogleReady={onGoogleReady} onGoogleUnavailable={onGoogleUnavailable} />
        </div>
      )}
    </div>
  );

  const summary = activeItinerary && getItinerarySummary(activeItinerary);
  const hasRouteActions = canStartJourney || canSaveOffline;
  const headerButton = 'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-brand-dark-blue hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue';

  return (
    <div ref={screenRef} className="relative h-full w-full" style={{ '--transit-navigation-offset': `${navigationOffset}px` } as CSSProperties}>
      {walkAccess.reporting?.gap && reportedLeg?.kind === 'walk' && reportedLeg.mobility && (
        <WalkReportDialog item={walkAccess.reporting} gap={walkAccess.reporting.gap}
          profile={reportedLeg.mobility.profile} onClose={() => walkAccess.report?.(undefined)} />
      )}
      {initialLocateOrigin && (
        <TransitOriginLocationDialog
          canLocate={!origin.query && origin.lookup.kind === 'idle'}
          dispatch={dispatch}
        />
      )}
      <div ref={setMapMenuSlot} className="pointer-events-none absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-30" />
      <div data-planner-home="" className={`absolute top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 z-20 -translate-x-1/2 ${mobilePlannerOpen ? 'hidden' : 'md:hidden'}`}>
        <HomeLogoLink className="bg-white shadow-md ring-1 ring-slate-900/10" />
      </div>
      <div data-planner-panels="" data-planner-open={mobilePlannerOpen} className={styles.overlay}>
        <div ref={searchRef} className={styles.search}>
          {!mapAllowed && tipPreview === 'filters' && <MapFiltersPreview />}
          <div className="relative z-10 flex min-h-11 justify-end md:hidden">
            {!mapAllowed && (
              <div className="pointer-events-auto flex w-full items-center justify-between">
                <button type="button" ref={mapMenuButton} aria-label="Yol Tarifi" aria-expanded={mobilePlannerOpen}
                  onClick={toggleMobilePlanner} className={`${headerButton} size-11 bg-white shadow-sm`}>
                  <Route aria-hidden="true" className="size-5" />
                </button>
                {selection && !journeyStep && (
                  <button type="button" aria-label="Rota sonucu" aria-expanded={showMobileRouteResult}
                    onClick={toggleMobileRouteResult} className={`${headerButton} size-11 bg-white shadow-sm`}>
                    <ListChecks aria-hidden="true" className="size-5" />
                  </button>
                )}
              </div>
            )}
          </div>
          <section aria-label="Rota planlayıcı" className={`pointer-events-auto relative z-0 mt-2 gap-2 rounded-2xl border border-gray-200 bg-white p-3 shadow-lg md:mt-0 md:grid ${mobilePlannerOpen ? 'grid' : 'hidden'}`}>
            <div className="flex items-center gap-1.5">
              <Link href="/" className={headerButton} aria-label="Ana sayfaya dön" title="Ana sayfaya dön">
                <ArrowLeft aria-hidden="true" className="size-5" />
              </Link>
              <h1 className="text-lg leading-tight font-bold whitespace-nowrap text-brand-dark-blue">Yol Tarifi</h1>
              <div className="ml-auto">
                <ScreenTips screen="planner" onPreview={setTipPreview} auto={!initialService && !initialLocateOrigin && !initialShortcut && !startWithPharmacies
                  && !startWithToilets && !startWithFuel && !startWithParking && !initialDirectory && !initialState?.destinationQuery && !(initialState?.origin && initialState.destination)} />
              </div>
              {sourceNotice && (
                <details className="relative">
                  <summary aria-label="Ulaşım rehberleri ve veri kaynakları" title="Ulaşım rehberleri ve veri kaynakları" className={`${headerButton} list-none [&::-webkit-details-marker]:hidden`}>
                    <Info aria-hidden="true" className="size-5" />
                  </summary>
                  <div className="absolute top-full right-0 z-40 w-[min(18rem,76vw)]">{sourceNotice}</div>
                </details>
              )}
              <button type="button" aria-label="Yol tarifi alanını kapat" onClick={closeMobilePlanner}
                className={`${headerButton} md:hidden`}>
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <form className="grid gap-2" aria-label="Başlangıç ve varış" onSubmit={(event) => {
              event.preventDefault();
              if (canCalculate && route.kind !== 'loading') submitRoute('submit-route');
            }}>
              {controls}
            </form>
            <hr className="my-1 border-slate-300" />
            <div ref={shortcutControls}>
              <TransitSavedShortcuts saved={saved} ready={ready} authLoading={authLoading} onShortcut={useShortcut} onShowSaved={() => {
                savedTrigger.current = 'stops';
                openSavedPanel({ kind: 'stops' });
              }} />
            </div>
            {mapAllowed && !selection && <MapFeedback />}
          </section>
          {hasOfflineRoute && (
            <a href={offlineTransitRouteUrl} className="pointer-events-auto mt-2 hidden min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-semibold text-brand-dark-blue shadow-sm hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue md:inline-flex">
              <WifiOff aria-hidden="true" className="size-4 shrink-0" />
              Çevrimdışı rota
            </a>
          )}
        </div>
        {consent !== undefined && !mapAllowed && (
          <div className={styles.mapNotice}>
            <section aria-label="Harita tercihi" className="pointer-events-auto m-auto flex max-w-sm flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-center text-sm text-slate-700 shadow-sm md:gap-3 md:p-6">
              <MapPinned className="hidden size-8 text-brand-soft-blue md:block" aria-hidden="true" />
              <h2 className="font-bold text-brand-dark-blue md:text-lg">Harita kapalı</h2>
              <p>Haritayı görmek için tercihlerden “Yol Tarifi haritası”nı açın. Hareket ölçümü isteğe bağlıdır.</p>
              <CookiePreferencesButton className="inline-flex min-h-11 items-center rounded-xl bg-brand-dark-blue px-4 font-semibold text-white hover:bg-brand-soft-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-dark-blue">
                Çerez tercihlerini aç
              </CookiePreferencesButton>
            </section>
          </div>
        )}
        <section ref={resultsRef} aria-label={showRouteResult ? 'Rota sonucu' : undefined}
          data-route-visible={showMobileRouteResult || !!journeyStep}
          data-expanded={showMobileRouteResult && detailsOpen}
          data-mobile-hidden={!showMobileRouteResult && !savedPanel && !nearbyAnchor && (!journeyStep || mobilePlannerOpen) && !showPharmacyList}
          className={`${styles.results} ${showRouteResult ? (hasRouteActions || previewOnly ? styles.withJourneyStart : '') : styles.singleResult} rounded-2xl border border-gray-200 bg-white shadow-lg`}>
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
            />
          )}
          {showPharmacyList && (
            <TransitPharmacyPanel
              pharmacies={visiblePharmacies}
              automaticUnavailable={pharmacyQuery.data?.automaticStatus === 'unavailable'}
              collection={pharmacyQuery.data}
              status={pharmacyQuery.isError ? 'error' : pharmacyQuery.isPending ? 'loading' : 'ready'}
              nearbyStatus={pharmacyProximity.status}
              nearbyMessage={pharmacyProximity.status === 'error' ? pharmacyProximity.message : ''}
              distanceById={nearbyPharmacies?.distances}
              onFindNearby={findNearbyPharmacies}
              onClearNearby={clearNearbyPharmacies}
              onRetry={pharmacyQuery.refetch}
              onClose={closePharmacies}
              onShowOnMap={showPharmacyOnMap}
              onRouteTo={routeToPharmacy}
            />
          )}
          {!savedPanel && !nearbyAnchor && !showPharmacyList && journeyStep && (
            <TransitJourneyPanel
              {...journeyStep}
              status={journey.status}
              target={journey.stage?.kind === 'ride' ? journey.target : undefined}
              cue={cue}
              retryLocation={journey.retryLocation}
              replanning={journey.replanning}
              onChangeAlighting={journey.changeAlighting}
              onBack={journey.back}
              onAdvance={journey.advance}
              onStop={stopJourney}
              share={providerRoute ? undefined : journeyShare}
              walk={walk}
              destination={destination.value?.name}
              overview={overview}
              onToggleMap={mapAllowed ? () => setOverview(!overview) : undefined}
              notices={providerRoute ? journey.itinerary?.metadata.notices : undefined}
            />
          )}
          {showRouteResult && cityPreview && (
            <div className="grid gap-2 p-3 text-xs text-brand-dark-blue" aria-label="3B rota önizlemesi">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm">3B rota önizlemesi</strong>
                <button type="button" onClick={() => switchBasemap(true)}
                  className="min-h-10 rounded-lg bg-brand-light-blue/40 px-3 font-semibold hover:bg-blue-100">
                  Google Maps’e dön
                </button>
              </div>
              <ol className="grid gap-1.5">
                {cityPreview.legs.map((leg, index) => (
                  <li key={index} className="flex flex-wrap items-baseline gap-x-2 border-l-4 pl-2" style={{borderColor: leg.color}}>
                    <strong>{leg.line}</strong><span>{leg.board} → {leg.alight}</span>
                  </li>
                ))}
              </ol>
              {/* Only our İstanbulkart totals from the municipal tariff. No provider legs or agency details. */}
              {selection?.fare?.fullKurus != null && selection.fare.studentKurus != null && (
                <TransitRouteFare showDetails={false} fare={{
                  fullKurus: selection.fare.fullKurus, studentKurus: selection.fare.studentKurus,
                  effectiveDate: selection.fare.effectiveDate, tariff: selection.fare.tariff, rides: [],
                }} />
              )}
              <p className="text-gray-600">Kesikli çizgiler yaklaşık yürüme bağlantılarıdır. Saat ve yönlendirme için Google Maps’e dön.</p>
            </div>
          )}
          {showRouteResult && summary && (
            <div className={`grid gap-2 p-3 ${hasRouteActions || previewOnly ? '' : 'md:hidden'}`}>
              <div className="flex items-center justify-between gap-2 md:hidden">
                <div className="min-w-0 text-sm text-gray-700">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <strong className="text-base text-brand-dark-blue">{previewOnly ? 'Rota önizlemesi' : summary.duration}</strong>
                    {!previewOnly && <span className="whitespace-nowrap tabular-nums">{summary.departureTime} → {summary.arrivalTime}</span>}
                  </p>
                  {!previewOnly && <p className="text-xs">{summary.walking}{travelMode !== 'walking' && <> · {summary.transfers}</>}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    ref={detailsToggle}
                    type="button"
                    aria-expanded={detailsOpen}
                    aria-controls={detailsId}
                    onClick={() => setDetailsOpen((current) => !current)}
                    className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-brand-light-blue/40 px-2.5 text-sm font-semibold text-brand-dark-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
                  >
                    {previewOnly ? 'Bölümler' : 'Adımlar'} <ChevronUp aria-hidden="true" className={`size-4 ${detailsOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <button type="button" aria-label="Rota sonucunu kapat" onClick={closeMobileRouteResult} className={headerButton}>
                    <X aria-hidden="true" className="size-5" />
                  </button>
                </div>
              </div>
              {!detailsOpen && activeItinerary?.metadata.dataVersion === 'google-transit' && (
                <p className="text-sm font-semibold text-brand-dark-blue md:hidden">
                  {activeItinerary.steps.flatMap(step => step.kind === 'ride' ? [step.lineCode] : []).join(' → ')}
                </p>
              )}
              {!detailsOpen && activeItinerary && (activeItinerary.metadata.dataVersion === 'google-transit' || activeItinerary.metadata.topologyReferenceDate
                || activeItinerary.steps.some(s => s.kind === 'ride' && s.iettTiming)) && (
                <p className="text-xs leading-relaxed text-gray-600 md:hidden">{getTransitCoverageNotice(activeItinerary)}</p>
              )}
              {routeFare && <div className="md:hidden"><TransitRouteFare fare={routeFare} showDetails={false} /></div>}
              {route.kind === 'success' && <>
                {isMobility(preference) && !previewOnly && !detailsOpen && route.alternatives.length > 1 && (
                  <div role="group" aria-label="Rota seçimi" className="flex gap-1.5 md:hidden">
                    {route.alternatives.map((item, index) => (
                      <button key={index} type="button" aria-pressed={index === route.selectedAlternative}
                        onClick={() => dispatch({ type: 'select-alternative', index })}
                        className="min-h-10 flex-1 rounded-lg border border-gray-200 text-xs font-semibold text-brand-dark-blue aria-pressed:border-brand-soft-blue aria-pressed:bg-brand-light-blue/40 focus-visible:outline-2">
                        {index + 1}. rota · {item.durationMinutes} dk
                        <span className="block text-[11px] font-normal">
                          {item.steps.length === 1 ? item.steps[0].distanceMeters.toLocaleString('tr-TR') + ' m'
                            : item.walkingMinutes + ' dk yürüme'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {activeItinerary && <MobilityNotice itinerary={activeItinerary} warnings={walkAccess.items} />}
                {previewChoices}
                <WalkAccessPanel access={walkAccess} itinerary={mapItinerary} />
                {!walkAccess.selected && <WalkElevationPanel key={route.selectedAlternative}
                  elevation={elevation} selectedStep={route.selectedStep} walkingOnly={travelMode === 'walking'}
                  compact={isMobility(preference)} />}
              </>}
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
            <div id={detailsId} className={`${detailsOpen ? 'block' : 'hidden'} min-h-0 p-3 pt-0 md:block md:overflow-y-auto md:overscroll-contain md:pt-3`}>
              {result}
            </div>
          )}
        </section>
      </div>
      {mapAllowed && <TransitExploreMap
        cityMap={inCity && (!googleRoute || useGoogle)}
        chooseGoogle={switchBasemap}
        googleFailed={googleFailed && inCity}
        switchNotice={currentSwitch?.message}
        initialService={initialService}
        centerOnOpen={centerOnOpen}
        originLocation={origin.value ?? undefined}
        onLeaveCity={leaveCity}
        selectedLocation={destination.value ?? origin.value ?? undefined}
        onChooseOrigin={(point) => {
          dispatch({ type: 'select-map-point', role: 'origin', value: point });
          setPharmacyView((current) => current === 'list' ? 'map' : current);
          setNearbyAnchor(null);
          setSavedPanel(null);
          setMobilePlannerOpen(true);
        }}
        accessToken={mapboxAccessToken}
        google={useGoogle && (!mapboxRoute || inCity)}
        onGoogleReady={onGoogleReady}
        onGoogleUnavailable={currentSwitch?.returning ? restorePreview : onGoogleUnavailable}
        itinerary={mapItinerary}
        cityPreview={cityPreview?.model}
        walkProfiles={elevation.profiles}
        walkWarnings={walkAccess.layer}
        selectedStep={journeyStep ? (overview ? null : stepIndex) : route.kind === 'success' ? route.selectedStep : null}
        walkingTurn={overview ? undefined : walk?.turn}
        journeyPosition={journey.position}
        following={!!journeyStep && !journeyStep.complete}
        journeyTarget={overview || previewTurn ? undefined : cue?.mapTarget ?? journey.target}
        pharmacyPoints={pharmacyPoints}
        showPharmacyList={showPharmacyList}
        startWithToilets={startWithToilets}
        startWithFuel={startWithFuel}
        initialVenueCity={initialVenueCity}
        initialDirectory={!compact && !initialShortcut ? initialDirectory : undefined}
        startWithParking={startWithParking}
        sharedWalkingEndpoints={sharedWalkingEndpoints}
        pharmacyFocus={pharmacyFocus}
        onTogglePharmacies={togglePharmacies}
        onClearPharmacyFocus={() => setPharmacyFocus(null)}
        onSelectDestination={selectMapDestination}
        onOpenNearby={openNearby}
        nearbyButtonRef={nearbyButton}
        mapInsets={insets}
        mapMenu={{
          target: mapMenuSlot,
          previewFilters: tipPreview === 'filters',
          triggerRef: mapMenuButton,
          showPlanner: mobilePlannerOpen,
          onTogglePlanner: toggleMobilePlanner,
          showNearby: Boolean(nearbyAnchor),
          onCloseNearby: closeNearby,
          hasOfflineRoute,
          hasRouteResult: Boolean(selection && !journeyStep),
          showRouteResult: showMobileRouteResult,
          onToggleRouteResult: toggleMobileRouteResult,
        }}
      />}
    </div>
  );
}

export default function TransitPlanner(props: TransitPlannerProps) {
  const { variant, fixedDestination } = props;
  const accountId = useAppSelector((state) => variant === 'full' && state.user.isAuthenticated ? state.user.user?.id : null);
  if (variant === 'detail' && !isPlannerLocation(fixedDestination)) return null;
  const destinationKey = fixedDestination
    ? JSON.stringify([fixedDestination.latitude, fixedDestination.longitude, fixedDestination.name])
    : undefined;
  return <PlannerControls key={JSON.stringify([destinationKey, accountId])} {...props} />;
}
