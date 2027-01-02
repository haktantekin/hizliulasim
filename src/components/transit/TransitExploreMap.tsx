'use client';

import type { InitialService } from '@/lib/maps/iett-link';
import { cityAt, venueCities, type VenueCity } from '@/lib/workplaces';
import { useParkingLayer } from './useParkingLayer';
import { useFuelLayer } from './useFuelLayer';
import { useDirectoryLayers, type DirectoryLayer } from './useDirectoryLayers';
import dynamic from 'next/dynamic';
import DirectionsMap from './DirectionsMap';
import MapFeedback from './MapFeedback';
import type { FollowTarget } from '@/lib/transit/journey-follow';
import { insideIstanbulMap } from '@/app/harita/ortakoy/istanbul';
import { initialFilters, toggleFilter } from '@/app/harita/ortakoy/layers';
import { BusFront, LocateFixed, LoaderCircle, Minus, Plus } from 'lucide-react';
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { emitTransitActivity } from '@/lib/activityEvent';
import { isLowMemoryPhone, isPlannerApp } from './map-device';
import { LineSelectionProvider } from '@/app/harita/ortakoy/LineSelection';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { accessKinds, type AccessKind } from '@/lib/transit/nearby-access';
import { useFreeWalk, useNeighborhood } from './useNeighborhood';
import type { TransitItinerary } from '@/lib/transit/contracts';
import { buildTransitMapModel, buildWalkingEndpointMapModel, type TransitMapModel } from '@/lib/transit/map-model';
import type { WalkingTurn } from '@/lib/maps/road';
import type { WalkProfiles } from '@/lib/transit/walk-elevation';
import type { WarningLayer } from '@/lib/transit/walk-access';
import type { PlannerLocation } from '@/lib/transit/share-url';
import type { TransitCmsPointLayer } from '@/lib/transit/points';
import TransitMapMenu, { type TransitMapMenuProps } from './TransitMapMenu';
import {
  EMPTY_TRANSIT_MAP_INSETS, readTransitExplorePoints, TRANSIT_POINT_LAYERS,
  type TransitExploreMapViewProps, type TransitExplorePoint, type TransitMapControls,
  type TransitMapInsets, type TransitMapPosition,
} from './transit-explore-map';

const MobileServiceMap = dynamic(() => import('./MobileServiceMap').catch(() => ({
  default: function FailedLine({ fallback }: { fallback: () => void }) {
    useEffect(fallback, [fallback]);
    return null;
  },
})), { ssr: false });

const CityMap = dynamic(() => import('./IstanbulDirectionsView').catch(() => ({
  default: function FailedMap({ onUnavailable }: TransitExploreMapViewProps) {
    useEffect(onUnavailable, [onUnavailable]);
    return null;
  },
})), {
  ssr: false,
  loading: () => <p className="grid h-full place-items-center text-sm" role="status">İstanbul haritası açılıyor…</p>,
});

function venueFocus(city: VenueCity): TransitMapPosition {
  const [latitude, longitude] = venueCities[city].center;
  return { latitude, longitude, accuracy: 4500, zoom: 12 };
}

const emptyPoints: TransitExplorePoint[] = [];
type PointLayerStatus = { kind: 'loading' | 'error' } | { kind: 'ready'; points: TransitExplorePoint[] };

function usePointLayer(layer: TransitCmsPointLayer, initiallyEnabled = false) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [status, setStatus] = useState<PointLayerStatus>({ kind: 'loading' });

  useEffect(() => {
    if (!enabled || status.kind !== 'loading') return;

    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/transit/points?layer=${layer}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Harita noktaları alınamadı');
        const points = readTransitExplorePoints(await response.json());
        if (!controller.signal.aborted) setStatus({ kind: 'ready', points });
      } catch {
        if (!controller.signal.aborted) setStatus({ kind: 'error' });
      }
    })();
    return () => controller.abort();
  }, [enabled, layer, status]);

  return {
    layer,
    enabled,
    label: TRANSIT_POINT_LAYERS[layer].label,
    status: status.kind,
    points: enabled && status.kind === 'ready' ? status.points : emptyPoints,
    toggle: () => setEnabled((current) => !current),
    retry: () => setStatus({ kind: 'loading' }),
  };
}

interface TransitExploreMapProps {
  cityMap: boolean;
  chooseGoogle: (enabled: boolean) => void;
  googleFailed: boolean;
  switchNotice?: string;
  initialService?: InitialService;
  centerOnOpen: boolean;
  originLocation?: PlannerLocation;
  onLeaveCity: () => void;
  selectedLocation?: PlannerLocation;
  onChooseOrigin: (value: PlannerLocation) => void;
  onGoogleReady: () => void;
  google: boolean;
  onGoogleUnavailable: () => void;
  accessToken?: string;
  itinerary: TransitItinerary | null;
  cityPreview?: TransitMapModel;
  selectedStep: number | null;
  walkingTurn?: WalkingTurn;
  walkProfiles?: WalkProfiles;
  walkWarnings?: WarningLayer;
  journeyPosition: TransitMapPosition | null;
  following: boolean;
  journeyTarget?: FollowTarget;
  mapInsets?: TransitMapInsets;
  mapMenu: Omit<TransitMapMenuProps, 'showGuides' | 'showToilets' | 'showPharmacies' | 'showRestaurants' | 'showParking' | 'showFuel' | 'showLibrary' | 'onToggleLibrary' | 'venues' | 'showMarket' | 'onToggleMarket' | 'showTaxi' | 'onToggleTaxi' | 'showBread' | 'onToggleBread' | 'showWifi' | 'onToggleWifi' | 'showCargo' | 'onToggleCargo' | 'showAtms' | 'showClinics' | 'onToggleAtms' | 'onToggleClinics' | 'onToggleFuel' | 'onToggleGuides' | 'onToggleToilets' | 'onTogglePharmacies' | 'onToggleRestaurants' | 'onToggleParking' | 'nearbyDisabled' | 'onToggleNearby'> & {
    target: HTMLElement | null;
    onCloseNearby: () => void;
  };
  onSelectDestination: TransitExploreMapViewProps['onSelectDestination'];
  onOpenNearby: TransitExploreMapViewProps['onOpenNearby'];
  nearbyButtonRef: RefObject<HTMLButtonElement | null>;
  pharmacyPoints: TransitExplorePoint[];
  showPharmacyList: boolean;
  startWithToilets: boolean;
  startWithFuel: boolean;
  initialDirectory?: DirectoryLayer;
  initialVenueCity?: VenueCity;
  startWithParking: boolean;
  sharedWalkingEndpoints?: { origin: PlannerLocation; destination: PlannerLocation };
  pharmacyFocus: TransitMapPosition | null;
  onTogglePharmacies: () => void;
  onClearPharmacyFocus: () => void;
}

// Only keep a map once it has been opened by the rider. While covered it
// takes one fresh GPS snapshot on opening the chooser, not a second
// continuous stream of updates. It stays inert until selected.
const JourneyMapSurface = memo(function JourneyMapSurface({ active, children }: { active: boolean; refresh?: number; children: ReactNode }) {
  return <div className="absolute inset-0" inert={!active} style={active ? undefined : { opacity: 0, pointerEvents: 'none' }}>
    {children}
  </div>;
}, (prev, next) => !prev.active && !next.active && prev.refresh === next.refresh);

const toolButton = 'grid size-10 shrink-0 place-items-center rounded-xl bg-white text-brand-dark-blue shadow-md ring-1 ring-slate-900/10 transition-colors hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:cursor-wait disabled:text-gray-400';

export default function TransitExploreMap({
  walkProfiles, walkWarnings,
  initialService, cityMap, chooseGoogle, googleFailed, centerOnOpen, originLocation, following, journeyTarget, onLeaveCity, selectedLocation, onChooseOrigin, google, onGoogleReady, onGoogleUnavailable, accessToken, itinerary, selectedStep, walkingTurn, journeyPosition, onSelectDestination, onOpenNearby, nearbyButtonRef,
  mapInsets = EMPTY_TRANSIT_MAP_INSETS, mapMenu, pharmacyPoints, showPharmacyList, pharmacyFocus,
  onTogglePharmacies, onClearPharmacyFocus, cityPreview, switchNotice,
  startWithToilets, startWithFuel, startWithParking, initialDirectory, initialVenueCity, sharedWalkingEndpoints,
}: TransitExploreMapProps) {
  const [cityFilters, setCityFilters] = useState(initialFilters);
  const [access, setAccess] = useState<AccessKind[]>(() => [...accessKinds]);
  const [tilted, setTilted] = useState(true);
  const [directLine, setDirectLine] = useState(initialService);
  // Share the line selection with the full planner. A filter, a GPS focus
  // or a landmark can hand off the camera without keeping two canvases.
  const [compactLine, setCompactLine] = useState(() => !!initialService &&
    typeof window !== 'undefined' && matchMedia('(pointer:coarse) and (max-width: 700px)').matches);
  const fullLine = useCallback(() => setCompactLine(false), []);
  const [closeCityDetail, setCloseDetail] = useState<(() => void) | null>(null);
  const onInspect = useCallback((close: (() => void) | null) => setCloseDetail(() => close), []);
  const inspecting = !!closeCityDetail || !!directLine;
  const dismissLine = useCallback(() => {
    setDirectLine(undefined);
    const url = new URL(window.location.href);
    for (const param of ['hat', 'yon', 'durak', 'varyant']) url.searchParams.delete(param);
    window.history.replaceState(null, '', url);
  }, []);
  const guides = usePointLayer('guides');
  const toilets = usePointLayer('toilets', startWithToilets);
  const restaurants = usePointLayer('restaurants');
  const parking = useParkingLayer(startWithParking);
  const fuel = useFuelLayer(startWithFuel);
  const { atms, clinics, cargo, wifi, bread, taxi, market, library, cafes, work, venueFilters } = useDirectoryLayers(initialDirectory, initialVenueCity);
  const [cityFocus, setCityFocus] = useState<TransitMapPosition | null>(() =>
    initialVenueCity && initialVenueCity !== 'istanbul' ? venueFocus(initialVenueCity) : null);
  // Both venue layers share one request, so report a failure only once.
  const layers = [guides, toilets, parking, fuel, atms, clinics, cargo, wifi, bread, taxi, market, library, cafes.enabled ? cafes : work, restaurants];
  const points = useMemo(() => ({ guides: guides.points, toilets: toilets.points, restaurants: restaurants.points, parking: parking.points, fuel: fuel.points, cafes: cafes.points, work: work.points, library: library.points, market: market.points, taxi: taxi.points, bread: bread.points, wifi: wifi.points, cargo: cargo.points, atms: atms.points, clinics: clinics.points, pharmacies: pharmacyPoints }),
    [guides.points, toilets.points, restaurants.points, parking.points, fuel.points, cafes.points, work.points, library.points, market.points, taxi.points, bread.points, wifi.points, cargo.points, atms.points, clinics.points, pharmacyPoints]);
  const { origin, destination } = sharedWalkingEndpoints ?? {};
  const model = useMemo(() => {
    if (cityPreview && !google) return cityPreview;
    if (itinerary) return buildTransitMapModel(itinerary, selectedStep, walkingTurn, walkProfiles, walkWarnings);
    // Keep both endpoints visible while a shared route is loading.
    return origin && destination ? buildWalkingEndpointMapModel(origin, destination) : null;
  }, [cityPreview, google, itinerary, selectedStep, walkingTurn, origin, destination, walkProfiles, walkWarnings]);
  const [leafletUnavailable, setLeafletUnavailable] = useState(false);
  const [cityControls, setCityControls] = useState<TransitMapControls | null>(null);
  const [otherControls, setOtherControls] = useState<TransitMapControls | null>(null);
  const mapOpened = useRef(false);
  const canAutoCenter = useRef(centerOnOpen && cityMap);
  const [focusPosition, setFocusPosition] = useState<TransitMapPosition | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const locationRequest = useRef(0);
  const handleLeafletUnavailable = useCallback(() => setLeafletUnavailable(true), []);
  const openNearbyFromPin = useCallback<TransitExploreMapViewProps['onOpenNearby']>((anchor) => {
    locationRequest.current++;
    setLocating(false);
    setLocationMessage('');
    onOpenNearby(anchor);
  }, [onOpenNearby]);
  const cameraInsets = useMemo(() => ({
    ...mapInsets,
    bottom: mapInsets.bottom + 36,
  }), [mapInsets]);
  const currentPosition = following ? journeyPosition : focusPosition;
  const mapFocus = pharmacyFocus ?? cityFocus ?? focusPosition;
  const camera = useRef<TransitMapPosition | null>(null);
  const view = {
    camera, selectedLocation, journeyTarget, following, model, points, onSelectDestination, onOpenNearby: openNearbyFromPin, mapInsets: cameraInsets, currentPosition,
    focusPosition: mapFocus,
  };
  const allow3D = typeof navigator !== 'undefined' && isPlannerApp(navigator.userAgent);
  const canChooseMap = cityMap && (google || allow3D) && (!mapFocus || insideIstanbulMap(mapFocus))
    && (!currentPosition || insideIstanbulMap(currentPosition))
    && (!model?.bounds || model.bounds.every(([latitude, longitude]) => insideIstanbulMap({ latitude, longitude })));
  const useCity = allow3D && canChooseMap && !google;
  const googleLine = google && canChooseMap && directLine ? { selection: directLine, close: dismissLine } : undefined;
  const closeDetail = googleLine?.close ?? closeCityDetail;
  const controls = useCity ? cityControls : otherControls;
  // Only a deliberate switch during navigation can park a loaded engine.
  // Stale timers are cancelled on switches, navigation end and unmount.
  const [parked, setParked] = useState<'city' | 'google' | null>(null);
  const navigating = allow3D && canChooseMap && following && !!journeyTarget && !googleFailed;
  const keepJourney = navigating && !itinerary?.metadata.dataVersion.startsWith('google-')
    && parked === (useCity ? 'google' : 'city');
  const [cityRefresh, refreshCity] = useState(0);
  const switchMap = (nextGoogle: boolean) => {
    if (!allow3D || nextGoogle === google) return;
    setParked(navigating && controls && !isLowMemoryPhone(navigator) ? (useCity ? 'city' : 'google') : null);
    chooseGoogle(nextGoogle);
  };
  useEffect(() => {
    if (!parked) return;
    const release = () => setParked(null);
    const timer = window.setTimeout(release, keepJourney ? 30000 : 0);
    const background = () => { if (document.hidden) release(); };
    document.addEventListener('visibilitychange', background);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', background);
    };
  }, [parked, keepJourney]);
  const detailOpen = !!googleLine || (useCity && inspecting);
  const { neighborhood, message, retry } = useNeighborhood(canChooseMap, access, model);
  const canWalk = !model && !following && !detailOpen && !showPharmacyList && !leafletUnavailable;
  const walk = useFreeWalk(canWalk && !!neighborhood, setFocusPosition);
  const loadingLayers = layers.filter(({ enabled, status }) => enabled && status === 'loading');
  const failedLayers = layers.filter(({ enabled, status }) => enabled && status === 'error');
  const overlayStyle = {
    '--transit-map-attribution-bottom': `max(env(safe-area-inset-bottom, 0px), ${mapInsets.bottom}px)`,
    '--transit-map-attribution-left': `max(env(safe-area-inset-left, 0px), ${mapInsets.left}px)`,
  } as CSSProperties;

  useEffect(() => () => { locationRequest.current++; }, []);

  useEffect(() => {
    if (!controls || mapOpened.current) return;
    mapOpened.current = true;
    emitTransitActivity('map_open');
  }, [controls]);

  // Read only an already granted permission. A gesture or a deep link takes precedence,
  // even if a slow GPS callback arrives after the user clears the planner.
  useEffect(() => {
    if (selectedLocation || mapFocus || model || inspecting) canAutoCenter.current = false;
  }, [selectedLocation, mapFocus, model, inspecting]);

  useEffect(() => {
    if (!canAutoCenter.current || !navigator.permissions || !navigator.geolocation) return;
    let active = true;
    const cancel = () => { canAutoCenter.current = false; };
    const request = locationRequest.current;
    const applicable = () => active && canAutoCenter.current && locationRequest.current === request;
    window.addEventListener('pointerdown', cancel, true);
    window.addEventListener('wheel', cancel, true);
    window.addEventListener('keydown', cancel, true);
    void navigator.permissions.query({ name: 'geolocation' }).then(({ state }) => {
      if (state !== 'granted' || !applicable()) return;
      requestCurrentPosition(navigator.geolocation, ({ coords: { latitude, longitude, accuracy } }) => {
        if (applicable()) setFocusPosition({ latitude, longitude, accuracy, zoom: 17 });
      }, () => {}, { maximumAge: 30_000, timeout: 7_000, enableHighAccuracy: false }, applicable);
    }).catch(() => {});
    return () => {
      active = false;
      window.removeEventListener('pointerdown', cancel, true);
      window.removeEventListener('wheel', cancel, true);
      window.removeEventListener('keydown', cancel, true);
    };
  }, []);

  function locate(showNearby: boolean) {
    if (!navigator.geolocation) {
      setLocationMessage('Tarayıcınız konum paylaşımını desteklemiyor.');
      return;
    }
    const request = ++locationRequest.current;
    setLocating(true);
    setLocationMessage('');
    requestCurrentPosition(
      navigator.geolocation,
      ({ coords: { latitude, longitude, accuracy } }) => {
        onClearPharmacyFocus();
        setCityFocus(null);
        const local = cityAt(latitude, longitude);
        if (local) venueFilters.changeCity(local);
        setFocusPosition({ latitude, longitude, accuracy, zoom: neighborhood ? 17 : undefined });
        setLocating(false);
        if (showNearby) onOpenNearby({ latitude, longitude, name: 'Konumum' });
      },
      (error) => {
        setLocating(false);
        setLocationMessage(error.code === 1
          ? 'Konum izni verilmedi. Bir harita pini seçebilir veya konum izni verebilirsiniz.'
          : 'Konumunuz alınamadı. Tekrar deneyebilirsiniz.');
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      () => request === locationRequest.current,
    );
  }

  const { target: mapMenuTarget, onCloseNearby, ...mapMenuProps } = mapMenu;

  return (
    <section aria-label="Keşif ve rota haritası" className="absolute inset-0 isolate overflow-hidden bg-slate-100" style={overlayStyle}>
      {mapMenuTarget && createPortal(
        <TransitMapMenu
          {...mapMenuProps}
          showPlanner={!detailOpen && mapMenuProps.showPlanner}
          onTogglePlanner={() => {
            closeDetail?.();
            if (!detailOpen || !mapMenuProps.showPlanner) mapMenuProps.onTogglePlanner();
          }}
          onToggleRouteResult={() => {
            closeDetail?.();
            if (!detailOpen || !mapMenuProps.showRouteResult) mapMenuProps.onToggleRouteResult();
          }}
          showRouteResult={!detailOpen && mapMenuProps.showRouteResult}
          cityOptions={canChooseMap ? {
            allow3D,
            access, walking: walk.walking,
            setAccess: next => {
              if (next.length) fullLine();
              else walk.stop();
              setAccess(next);
            },
            toggleWalk: !canWalk ? undefined : () => {
              if (walk.walking) return walk.stop();
              if (mapMenuProps.showPlanner) mapMenuProps.onTogglePlanner();
              if (mapMenuProps.showNearby) onCloseNearby();
              fullLine();
              if (!access.length) setAccess([...accessKinds]);
              onClearPharmacyFocus();
              setCityFocus(null);
              locationRequest.current++;
              setLocating(false);
              setLocationMessage('');
              walk.start();
            },
            google, chooseGoogle: switchMap,
            prepareCity: () => {
              if (keepJourney && !useCity && cityControls) refreshCity(n => n + 1);
            },
            visible: cityFilters.visible,
            change: (filters) => {
              if (filters.visible.some(key => !initialFilters.visible.includes(key))) fullLine();
              setCityFilters(filters);
            },
            visitDistrict: model ? undefined : ([longitude, latitude]) => {
              walk.stop();
              closeDetail?.();
              onClearPharmacyFocus();
              locationRequest.current++;
              setLocating(false);
              setLocationMessage('');
              setCityFocus({ longitude, latitude, accuracy: 0, zoom: 16.45 });
            },
          } : undefined}
          showGuides={useCity ? cityFilters.visible.includes('guides') : guides.enabled}
          showToilets={toilets.enabled}
          showPharmacies={showPharmacyList}
          showRestaurants={restaurants.enabled}
          showParking={parking.enabled}
          showFuel={fuel.enabled}
          onToggleFuel={fuel.toggle}
          showCargo={cargo.enabled}
          showWifi={wifi.enabled}
          showBread={bread.enabled}
          showTaxi={taxi.enabled}
          showMarket={market.enabled}
          showLibrary={library.enabled}
          venues={{ cafes, work, ...venueFilters, changeCity: city => {
            walk.stop();
            closeDetail?.();
            onClearPharmacyFocus();
            locationRequest.current++;
            setLocating(false);
            setLocationMessage('');
            venueFilters.changeCity(city);
            setCityFocus(venueFocus(city));
          } }}
          onToggleCargo={cargo.toggle}
          onToggleWifi={wifi.toggle}
          onToggleBread={bread.toggle}
          onToggleTaxi={taxi.toggle}
          onToggleMarket={market.toggle}
          onToggleLibrary={library.toggle}
          showAtms={atms.enabled}
          showClinics={clinics.enabled}
          onToggleAtms={atms.toggle}
          onToggleClinics={clinics.toggle}
          onToggleGuides={useCity ? () => setCityFilters((active) => toggleFilter(active, 'guides')) : guides.toggle}
          onToggleToilets={toilets.toggle}
          onTogglePharmacies={() => {
            if (!showPharmacyList) closeDetail?.();
            onTogglePharmacies();
          }}
          onToggleRestaurants={restaurants.toggle}
          onToggleParking={parking.toggle}
          nearbyDisabled={!controls || locating}
          showNearby={!detailOpen && mapMenuProps.showNearby}
          onToggleNearby={() => {
            closeDetail?.();
            if (!mapMenuProps.showNearby) locate(true);
            else if (!detailOpen) onCloseNearby();
          }}
        />,
        mapMenuTarget,
      )}
      {leafletUnavailable ? (
        <div className="grid h-full place-items-center p-4 text-center text-sm text-gray-600">
          <div className="max-w-sm space-y-3">
            <p role="status">Harita yüklenemedi. Başlangıç ve hedef aramasıyla rota hesaplayabilirsiniz.</p>
            <MapFeedback />
          </div>
        </div>
      ) : (
        <LineSelectionProvider>
          <div className="absolute inset-0 isolate">
            {(useCity || (keepJourney && cityControls)) && <JourneyMapSurface active={useCity} refresh={cityRefresh}>
              {directLine && compactLine && !model && !currentPosition && !mapFocus && !layers.some(l => l.enabled) && !pharmacyPoints.length
                ? <MobileServiceMap selection={directLine} camera={camera} onControlsReady={setCityControls}
                    tilted={tilted} onTilt={setTilted} filters={cityFilters} close={dismissLine} fallback={fullLine} onInspect={onInspect} />
                : <CityMap {...view} neighborhood={neighborhood} initialService={directLine} onDismissLine={dismissLine} paused={!useCity} prepare={cityRefresh} onControlsReady={setCityControls} onUnavailable={onLeaveCity} filters={cityFilters} tilted={tilted} onTilt={setTilted}
                following={following} target={journeyTarget} originLocation={originLocation} onChooseOrigin={onChooseOrigin} selectedLocation={selectedLocation} onInspect={onInspect} />}
            </JourneyMapSurface>}
            {(!useCity || (keepJourney && otherControls)) && <JourneyMapSurface active={!useCity}>
              <DirectionsMap {...view} neighborhood={neighborhood} paused={useCity} onControlsReady={setOtherControls} accessToken={accessToken} google={google || useCity} onGoogleReady={onGoogleReady} onGoogleUnavailable={onGoogleUnavailable}
                service={googleLine}
                googleGeometry={itinerary?.metadata.dataVersion.startsWith('google-') ?? false} onUnavailable={handleLeafletUnavailable} />
            </JourneyMapSurface>}
          </div>
        </LineSelectionProvider>
      )}
      {!leafletUnavailable && !detailOpen && (
        <>
          {google && (neighborhood || !!model?.warnings?.items.length) && (
            <a className="absolute z-10 rounded bg-white/95 px-1 text-[10px] text-brand-dark-blue underline"
              style={{ left: mapInsets.left + 12, bottom: mapInsets.bottom + 24 }}
              href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
          )}
          {neighborhood && (walk.walking || (canWalk && walk.message) || message) && (
            <div data-map-obstacle data-access-status className="absolute z-10 max-w-[min(14rem,calc(100%-2rem))] rounded-xl bg-white/95 px-2.5 py-1.5 text-xs text-brand-dark-blue shadow-md max-md:mb-12"
              style={{ bottom: mapInsets.bottom + (model?.hasApproximateGeometry ? 76 : 46), left: mapInsets.left + 12 }}>
              {walk.walking && <div className="flex flex-wrap items-center gap-x-2 font-bold">Serbest yürüyüş
                <button type="button" onClick={walk.stop} className="min-h-8 underline underline-offset-2">Durdur</button>
              </div>}
              <div role="status">{(canWalk && walk.message) || message}</div>
              {retry && <button type="button" className="min-h-8 font-bold underline" onClick={retry}>Tekrar dene</button>}
            </div>
          )}
          <div className="pointer-events-none absolute right-[max(0.75rem,env(safe-area-inset-right))] z-10 grid max-w-[calc(100%-1.5rem)] justify-items-end gap-1.5 md:mt-12"
            style={{ top: `max(calc(env(safe-area-inset-top, 0px) + 0.75rem), ${mapInsets.top + 8}px)` }}>
            {switchNotice && <p role="status" className="max-w-60 rounded-lg bg-white px-3 py-2 text-xs text-brand-dark-blue shadow">{switchNotice}</p>}
            {googleFailed && <p role="status" className="max-w-60 rounded-lg bg-white px-3 py-2 text-xs text-brand-dark-blue shadow">Google Maps açılamadı. {useCity ? 'Hızlı Ulaşım haritasıyla devam edebilirsin.' : 'Alternatif harita yükleniyor.'}</p>}
            {loadingLayers.length > 0 && <p role="status" className="rounded-lg bg-white/95 px-2 py-1 text-xs text-gray-600 shadow-sm">Harita noktaları yükleniyor…</p>}
            {failedLayers.map(({ layer, label, retry }) => (
              <p key={layer} role="status" className="pointer-events-auto flex flex-wrap items-center gap-x-2 rounded-lg bg-white/95 px-2 text-xs text-gray-700 shadow-sm">
                {label} noktaları yüklenemedi.
                <button type="button" aria-label={`${label} noktalarını tekrar yükle`} className="min-h-8 font-semibold underline underline-offset-2" onClick={retry}>Tekrar dene</button>
              </p>
            ))}
          </div>

          <div className="absolute right-[max(0.75rem,env(safe-area-inset-right))] z-10 grid justify-items-end gap-2"
            style={{ bottom: `max(calc(env(safe-area-inset-bottom, 0px) + 2rem), ${mapInsets.bottom + 30}px)` }}>
            <div role="status" className={locationMessage || locating ? 'max-w-56 rounded-xl bg-white px-3 py-2 text-xs text-gray-700 shadow-md' : 'sr-only'}>
              {locationMessage || (locating ? 'Konumunuz alınıyor…' : currentPosition ? 'Konumunuz haritada gösteriliyor.' : '')}
            </div>
            <button data-map-obstacle ref={nearbyButtonRef} type="button" title="Konumunuzun yakınındaki seferleri göster"
              disabled={!controls || locating} onClick={() => locate(true)}
              className="hidden min-h-10 items-center gap-1.5 rounded-xl bg-white px-2.5 text-xs font-bold text-brand-dark-blue shadow-md ring-1 ring-slate-900/10 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:text-gray-400 md:inline-flex">
              <BusFront aria-hidden="true" className="size-4" /> Yakındaki seferler
            </button>
            <div data-map-obstacle data-city-tools={canChooseMap || undefined} role="group" aria-label="Harita kontrolleri" className="flex items-end gap-1.5 md:flex-col">
              {useCity && (
                <button type="button" className={toolButton + ' text-sm font-bold'}
                  aria-label={tilted ? '2B görünüme geç' : '3B görünüme geç'} onClick={() => setTilted((v) => !v)}>
                  {tilted ? '2B' : '3B'}
                </button>
              )}
              <button type="button" aria-label="Konumumu göster"  title="Konumumu göster" aria-busy={locating}
                disabled={!controls || locating} onClick={() => locate(false)} className={toolButton}>
                {locating ? <LoaderCircle aria-hidden className="size-[18px] motion-safe:animate-spin" /> : <LocateFixed aria-hidden className="size-[18px]" />}
              </button>
              <button type="button" aria-label="Yakınlaştır" title="Yakınlaştır" disabled={!controls} onClick={() => controls?.zoomIn()} className={toolButton}>
                <Plus aria-hidden className="size-[18px]" />
              </button>
              <button type="button" aria-label="Uzaklaştır" title="Uzaklaştır" disabled={!controls} onClick={() => controls?.zoomOut()} className={toolButton}>
                <Minus aria-hidden className="size-[18px]" />
              </button>
            </div>
          </div>
          {model?.hasApproximateGeometry && (
            <p data-map-obstacle data-city-legend={canChooseMap || undefined} className="pointer-events-none absolute z-10 flex max-w-[min(12rem,calc(100%-10rem))] items-center gap-1.5 rounded-md bg-white/95 px-2 py-1 text-[11px] text-gray-700 shadow-sm md:max-w-none"
              style={{ left: `max(calc(env(safe-area-inset-left, 0px) + 0.75rem), ${mapInsets.left + 8}px)`, bottom: `max(calc(env(safe-area-inset-bottom, 0px) + 2rem), ${mapInsets.bottom + 30}px)` }}>
              <span aria-hidden="true" className="w-4 shrink-0 border-t-2 border-dashed border-gray-600" />
              Kesik çizgi: Yaklaşık güzergâh
            </p>
          )}
        </>
      )}
    </section>
  );
}
