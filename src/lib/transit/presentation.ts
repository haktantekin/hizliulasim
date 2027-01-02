import { BROKEN_DURAK_SLUGS } from '../../broken-redirects.ts';
import { buildDurakSlug } from '../slugify.ts';
import type {
  Coordinate, RoutePreference, RouteTravelMode, TransitBoardingPoint, TransitItinerary, TransitMode, TransitProviderCoverage,
} from './contracts.ts';
import { coordinatesInRouteSearchArea } from './route-search-area.ts';
import { isMobility } from './mobility.ts';
import { formatIstanbulTimeInput, getArrivalInputError, parseIstanbulTimeInput } from './planner-time.ts';
import type { TransitPilotMode } from './pilot-data.ts';
import type { InitialPlannerState, PlannerLocation, ShareablePlannerState } from './share-url.ts';

const modes = {
  walking: { label: 'Yürüme', color: '#2467c4', icon: 'footprints' },
  bus: { label: 'Otobüs', color: '#f59e0b', icon: 'bus' },
  metro: { label: 'Metro', color: '#dc2626', icon: 'train-front' },
  tram: { label: 'Tramvay', color: '#e11d48', icon: 'tram-front' },
  rail: { label: 'Tren', color: '#881337', icon: 'train-track' },
  ferry: { label: 'Vapur', color: '#2563eb', icon: 'ship' },
  funicular: { label: 'Füniküler', color: '#be123c', icon: 'cable-car' },
  cable_car: { label: 'Teleferik', color: '#9f1239', icon: 'cable-car' },
  minibus: { label: 'Minibüs', color: '#7c3aed', icon: 'van' },
} as const satisfies Record<TransitMode, { label: string; color: string; icon: string }>;

export type ModePresentation = (typeof modes)[TransitMode];

type RideMode = Exclude<TransitMode, 'walking'>;
export type TimelineStop = { name: string; href?: string };

export type TimelineItem = { stepIndex: number; time: string } & (
  | { kind: 'walk'; mode: 'walking'; durationMinutes: number; instruction: string }
  | { kind: 'board'; mode: RideMode; lineCode: string; vehicle: string; stop: TimelineStop; action: string; stopCountLabel: string }
  | { kind: 'alight'; mode: RideMode; stop: TimelineStop; action: string }
);

const boardingVehicles: Record<RideMode, string> = {
  bus: 'otobüsüne',
  metro: 'metrosuna',
  tram: 'tramvayına',
  rail: 'trenine',
  ferry: 'vapuruna',
  funicular: 'fünikülerine',
  cable_car: 'teleferiğine',
  minibus: 'minibüsüne',
};

const siteOrigin = 'https://hizliulasim.com';
const canonicalStopPath = /^\/otobus-duraklari\/([a-z0-9]+(?:-[a-z0-9]+)*-[0-9]+)$/;

export function getModePresentation(mode: TransitMode): ModePresentation {
  return modes[mode];
}

const travelModeLabels = {
  transit: 'Tümü',
  walking: 'Yürüyerek',
  bus: 'Otobüs',
  metro: 'Metro',
  minibus: 'Minibüs',
} as const satisfies Record<RouteTravelMode, string>;

const selectableTravelModes = ['transit', 'walking', 'bus', 'metro'] as const satisfies readonly RouteTravelMode[];

const providerLabels = {
  iett: 'İETT',
  metro: 'Metro İstanbul',
  tcdd: 'Marmaray',
  sehirhatlari: 'Şehir Hatları',
  minibus: 'Minibüs',
} as const;

export function getTravelModeLabel(mode: RouteTravelMode): string {
  return travelModeLabels[mode];
}

export function getSelectableTravelModes(pilotModes: readonly TransitPilotMode[] = []): readonly RouteTravelMode[] {
  return pilotModes.includes('minibus') ? [...selectableTravelModes, 'minibus'] : selectableTravelModes;
}

export function getUsedTransitModes(itinerary: TransitItinerary): RideMode[] {
  const used = new Set<RideMode>();
  for (const step of itinerary.steps) {
    if (step.kind === 'ride') used.add(step.mode);
  }
  return [...used];
}

export function getTransitCoverageNotice(
  itinerary: TransitItinerary,
  coverage?: readonly Readonly<Omit<TransitProviderCoverage, 'modes'> & { modes: readonly RideMode[] }>[],
): string | null {
  const rides = itinerary.steps.filter(step => step.kind === 'ride');
  if (!rides.length) return null;
  if (itinerary.metadata.dataVersion === 'google-transit') {
    return 'Google Maps · Sefer saatleri ve varış süresi tahminidir. İlk bekleme süreye dahildir.';
  }
  if (rides.every(step => step.iettTiming)) {
    const live = rides.filter(step => step.iettTiming?.source === 'vehicle').map(step => step.lineCode);
    const wait = rides.reduce((total, step) => total + (step.iettTiming?.waitMinutes ?? 0), 0);
    const source = [
      ...(rides.some(step => step.iettTiming?.scheduledAt) ? ['Haftalık İETT tarifesi'] : []),
      ...(live.length ? [`${[...new Set(live)].join(', ')} araç konumu`] : []),
    ].join(' ve ');
    return `${source} · ${wait ? wait + ' dk bekleme dahil. ' : ''}Varış saati tahminidir.`;
  }
  if (itinerary.metadata.topologyReferenceDate) {
    return 'Güncel sefer takvimi doğrulanamadı. Son bilinen güzergâh kullanıldı. Saatler tahminidir.';
  }
  const usedModes = new Set(getUsedTransitModes(itinerary));
  const estimated = itinerary.steps.some((step) => step.kind === 'ride' && step.estimatedDuration === true);
  if (!coverage) {
    return `Bu rota mevcut İETT otobüs verisiyle hesaplandı.${estimated ? ' Bazı yolculuk süreleri tahminidir.' : ''}`;
  }

  const staleProviders = coverage
    .filter((entry) => entry.status === 'stale' && entry.modes.some((mode) => usedModes.has(mode)))
    .map((entry) => providerLabels[entry.provider]);
  const notices: string[] = [];
  if (staleProviders.length > 0) {
    notices.push(`${staleProviders.join(', ')} için son doğrulanmış paket kullanılıyor.`);
  }
  if (estimated) notices.push('Bazı yolculuk süreleri tahminidir.');
  return notices.length > 0 ? notices.join(' ') : null;
}

export function getCanonicalStopHref(href: string | undefined): string | undefined {
  if (typeof href !== 'string' || href.trim() !== href) return undefined;

  const path = href.startsWith(`${siteOrigin}/`) ? href.slice(siteOrigin.length) : href;
  const match = canonicalStopPath.exec(path);
  return match && !BROKEN_DURAK_SLUGS.has(match[1]) ? href : undefined;
}

function getStopLabel(point: TransitBoardingPoint, includeBusCode: boolean): TimelineStop {
  if (includeBusCode && point.code && /^\d{1,12}$/u.test(point.code)) {
    const name = point.name.trim() + ' (' + point.code + ')';
    const href = getCanonicalStopHref('/otobus-duraklari/' + buildDurakSlug(point.name, point.code));
    return href ? { name, href } : { name };
  }
  const href = getCanonicalStopHref(point.contentLink?.canonicalUrl);
  return href ? { name: point.name, href } : { name: point.name };
}

export function buildTimelineItems(itinerary: TransitItinerary, showStopDetails = false): TimelineItem[] {
  return itinerary.steps.flatMap<TimelineItem>((step, stepIndex) => {
    if (step.kind === 'walk') {
      return {
        kind: 'walk', mode: step.mode, stepIndex, durationMinutes: step.durationMinutes,
        time: step.departureTime, instruction: showStopDetails
          ? `Yaklaşık ${Math.round(step.distanceMeters)} m · ${step.durationMinutes} dk yürü`
          : `${step.durationMinutes} dk yürü`,
      };
    }

    return [
      {
        kind: 'board', mode: step.mode, stepIndex, lineCode: step.lineCode,
        stop: getStopLabel(step.board, showStopDetails && step.mode === 'bus'),
        vehicle: boardingVehicles[step.mode], action: 'durağında bin', time: step.departureTime,
        stopCountLabel: [`${step.stopCount} durak`, ...(step.iettTiming ? [
          step.iettTiming.source === 'vehicle' ? 'Canlı tahmin' : 'Planlı sefer',
          step.iettTiming.waitMinutes ? `${step.iettTiming.waitMinutes} dk bekleme` : '1 dk’dan az bekleme',
        ] : [])].join(' · '),
      },
      {
        kind: 'alight', mode: step.mode, stepIndex, stop: getStopLabel(step.alight, showStopDetails && step.mode === 'bus'),
        action: 'durağında in', time: step.arrivalTime,
      },
    ];
  });
}

export function getItinerarySummary(itinerary: TransitItinerary) {
  const { durationMinutes, walkingMinutes, transferCount, departureTime, arrivalTime } = itinerary;
  return {
    duration: `${durationMinutes} dk`,
    walking: `${walkingMinutes} dk yürüme`,
    transfers: transferCount === 0 ? 'Aktarmasız' : `${transferCount} aktarma`,
    departureTime,
    arrivalTime,
  };
}

export type PlannerEndpointRole = 'origin' | 'destination';

export interface PlannerPrediction {
  id: string;
  description: string;
  coordinate?: Coordinate;
}

type ShortcutRouteIntent = { destination: PlannerLocation; departureAt: string };

type PendingLookup =
  | { kind: 'search'; id: number; query: string }
  | { kind: 'details'; id: number; prediction: PlannerPrediction; shortcut?: ShortcutRouteIntent }
  | { kind: 'geolocation'; id: number; shortcut?: ShortcutRouteIntent };

export type PlannerLookup =
  | PendingLookup
  | { kind: 'idle' }
  | { kind: 'suggestions'; predictions: PlannerPrediction[] }
  | { kind: 'error'; message: string };

export interface PlannerEndpoint {
  value: PlannerLocation | null;
  query: string;
  lookup: PlannerLookup;
  usesCurrentLocation: boolean;
}

export type PlannerRoute =
  | { kind: 'idle' }
  | ({ kind: 'loading'; id: number } & Omit<ShareablePlannerState, 'selectedAlternative'>)
  | {
    kind: 'success'; departureAt: string; alternatives: TransitItinerary[]; selectedAlternative: number;
    selectedStep: number | null; arrivalAt?: string; providerCoverage?: TransitProviderCoverage[];
  }
  | { kind: 'error'; message: string };

export interface PlannerState {
  origin: PlannerEndpoint;
  destination: PlannerEndpoint;
  pendingSearchRoute?: boolean;
  destinationLocked: boolean;
  departureAt: string;
  arrivalInput: string | null;
  preference: RoutePreference;
  travelMode: RouteTravelMode;
  requestedAlternative: number;
  route: PlannerRoute;
  serial: number;
}

export type PlannerAction =
  | ({ role: PlannerEndpointRole } & (
    | { type: 'edit-location'; query: string }
    | { type: 'suggestions'; id: number; predictions: PlannerPrediction[] }
    | { type: 'choose-place'; placeId: string }
    | { type: 'select-map-point'; value: PlannerLocation }
    | { type: 'locate' }
    | { type: 'resolve-location'; id: number; value: PlannerLocation }
    | { type: 'lookup-failed'; id: number; message: string }
  ))
  | { type: 'swap-locations' }
  | { type: 'route-to-saved'; destination: PlannerLocation; departureAt: string }
  | { type: 'route-to-pharmacy'; destination: PlannerLocation; departureAt: string; currentLocation?: PlannerLocation }
  | { type: 'set-preference'; preference: RoutePreference }
  | { type: 'set-travel-mode'; travelMode: RouteTravelMode }
  | { type: 'set-arrival-input'; value: string | null }
  | { type: 'submit-route'; departureAt: string }
  | {
    type: 'route-succeeded'; id: number; departureAt: string; alternatives: TransitItinerary[];
    providerCoverage?: TransitProviderCoverage[];
  }
  | { type: 'route-failed'; id: number; message: string }
  | { type: 'cancel-route' }
  | { type: 'leave-google'; departureAt: string; browsing?: boolean }
  | { type: 'retry-route'; departureAt: string }
  | { type: 'select-alternative'; index: number }
  | { type: 'select-step'; index: number };

export function isPlannerLocation(value: PlannerLocation | undefined): boolean {
  return !!value && coordinatesInRouteSearchArea(value.latitude, value.longitude);
}

export function getCurrentDepartureAt(now = new Date()): string {
  return now.toISOString();
}

export function getCurrentLocationButtonVisibility(
  variant: 'full' | 'home' | 'detail',
  origin: PlannerEndpoint,
  destination: PlannerEndpoint,
): { origin: boolean; destination: boolean } {
  if (variant !== 'full') return { origin: true, destination: false };
  return {
    origin: !destination.usesCurrentLocation,
    destination: !origin.usesCurrentLocation,
  };
}

function selectedEndpoint(location?: PlannerLocation, usesCurrentLocation = location?.name === 'Konumum'): PlannerEndpoint {
  if (!location) return { value: null, query: '', lookup: { kind: 'idle' }, usesCurrentLocation: false };
  if (isPlannerLocation(location)) {
    return { value: location, query: location.name, lookup: { kind: 'idle' }, usesCurrentLocation };
  }

  const message = Number.isFinite(location.latitude) && Number.isFinite(location.longitude)
    ? 'Bu konum rota arama alanının dışında. İstanbul ve çevresinde bir yer seçin.'
    : 'Konumun koordinatları alınamadı. Yer aramasını kullanabilirsiniz.';
  return { value: null, query: location.name, lookup: { kind: 'error', message }, usesCurrentLocation: false };
}

function calculateRoute(state: PlannerState, departureAt: string): PlannerState {
  const { origin, destination, preference, travelMode, arrivalInput } = state;
  if (!origin.value || !destination.value) return { ...state, route: { kind: 'idle' } };
  const arrival = arrivalInput === null ? undefined : parseIstanbulTimeInput(arrivalInput);
  const now = Date.parse(departureAt);
  if (arrivalInput !== null && (!Number.isFinite(now) || getArrivalInputError(arrival, now))) return state;
  const arrivalAt = arrival === undefined ? undefined : new Date(arrival).toISOString();
  const id = state.serial + 1;
  return {
    ...state,
    serial: id,
    departureAt,
    route: {
      kind: 'loading', id, origin: origin.value, destination: destination.value, departureAt, preference, travelMode,
      ...(arrivalAt && { arrivalAt }),
    },
  };
}

function invalidateRoute(state: PlannerState): PlannerState {
  return { ...state, requestedAlternative: 0, route: { kind: 'idle' } };
}

export function createPlannerState(
  initialState: InitialPlannerState = {},
  fixedDestination?: PlannerLocation,
): PlannerState {
  const arrival = initialState.arrivalAt ? Date.parse(initialState.arrivalAt) : NaN;
  const state: PlannerState = {
    origin: selectedEndpoint(initialState.origin),
    destination: selectedEndpoint(fixedDestination ?? initialState.destination),
    destinationLocked: fixedDestination !== undefined,
    departureAt: initialState.departureAt ?? '',
    arrivalInput: Number.isFinite(arrival) ? formatIstanbulTimeInput(arrival) : null,
    preference: initialState.travelMode === 'walking' && !isMobility(initialState.preference)
      ? 'fastest' : initialState.preference ?? 'fastest',
    travelMode: initialState.travelMode ?? 'transit',
    requestedAlternative: initialState.selectedAlternative ?? 0,
    route: { kind: 'idle' },
    serial: 0,
  };
  const query = initialState.destinationQuery;
  if (!query || fixedDestination || initialState.destination) return state;
  const search = reduceLocation(state, { type: 'edit-location', role: 'destination', query });
  return { ...search, pendingSearchRoute: true };
}

function replaceEndpoint(
  state: PlannerState, role: PlannerEndpointRole, endpoint: PlannerEndpoint,
): PlannerState {
  const next = { ...state, [role]: endpoint };
  return state[role].value === endpoint.value ? next : invalidateRoute(next);
}

function reduceLocation(state: PlannerState, action: Extract<PlannerAction, { role: PlannerEndpointRole }>): PlannerState {
  const { role } = action;
  if (role === 'destination' && state.destinationLocked) return state;
  const endpoint = state[role];
  const { lookup } = endpoint;
  const id = state.serial + 1;

  switch (action.type) {
    case 'edit-location': {
      const query = action.query.trim();
      if (query.length < 2) {
        return replaceEndpoint(state, role, {
          value: null, query: action.query, lookup: { kind: 'idle' }, usesCurrentLocation: false,
        });
      }
      return replaceEndpoint({ ...state, serial: id }, role, {
        value: null, query: action.query, lookup: { kind: 'search', id, query }, usesCurrentLocation: false,
      });
    }
    case 'suggestions': {
      if (lookup.kind !== 'search' || lookup.id !== action.id) return state;
      const next = replaceEndpoint(state, role, { ...endpoint, lookup: { kind: 'suggestions', predictions: action.predictions } });
      if (role === 'destination' && state.pendingSearchRoute && action.predictions.length === 1) {
        return reduceLocation(next, { type: 'choose-place', role, placeId: action.predictions[0].id });
      }
      return next;
    }
    case 'choose-place': {
      if (lookup.kind !== 'suggestions') return state;
      const prediction = lookup.predictions.find((item) => item.id === action.placeId);
      if (!prediction) return state;
      return replaceEndpoint({ ...state, serial: id }, role, {
        value: null, query: prediction.description, lookup: { kind: 'details', id, prediction }, usesCurrentLocation: false,
      });
    }
    case 'locate':
      return replaceEndpoint({ ...state, serial: id }, role, {
        value: null, query: endpoint.value ? '' : endpoint.query,
        lookup: { kind: 'geolocation', id }, usesCurrentLocation: true,
      });
    case 'select-map-point':
      return replaceEndpoint(state, role, selectedEndpoint(action.value, false));
    case 'resolve-location': {
      if ((lookup.kind !== 'details' && lookup.kind !== 'geolocation') || lookup.id !== action.id) return state;
      const selection = selectedEndpoint(action.value, lookup.kind === 'geolocation');
      const next = replaceEndpoint(state, role, selection.value ? selection : {
        ...endpoint, lookup: selection.lookup, usesCurrentLocation: false,
      });
      if (role === 'origin' && selection.value && lookup.shortcut?.destination === next.destination.value) {
        return calculateRoute(next, lookup.shortcut.departureAt);
      }
      // Location and place details can finish in either order. An empty departure
      // makes the route request use the current time, even after a long permission prompt.
      if (next.pendingSearchRoute && next.origin.usesCurrentLocation && next.origin.value && next.destination.value) {
        return calculateRoute({ ...next, pendingSearchRoute: false }, '');
      }
      return next;
    }
    case 'lookup-failed':
      if (!('id' in lookup) || lookup.id !== action.id) return state;
      return replaceEndpoint(state, role, {
        ...endpoint, lookup: { kind: 'error', message: action.message }, usesCurrentLocation: false,
      });
  }
}

export function reducePlanner(state: PlannerState, action: PlannerAction): PlannerState {
  if (state.pendingSearchRoute && (action.type === 'edit-location' || action.type === 'select-map-point'
    || action.type === 'route-to-saved' || action.type === 'route-to-pharmacy'
    || (action.type === 'locate' && action.role === 'destination'))) {
    state = { ...state, pendingSearchRoute: false };
  }
  if ('role' in action) return reduceLocation(state, action);
  const { origin, destination, route } = state;

  switch (action.type) {
    case 'route-to-saved':
    case 'route-to-pharmacy': {
      if (state.destinationLocked) return state;
      const next = replaceEndpoint(state, 'destination', selectedEndpoint(action.destination, false));
      if (!next.destination.value) return next;
      if (origin.value && !origin.usesCurrentLocation) return calculateRoute(next, action.departureAt);
      if (action.type === 'route-to-pharmacy' && action.currentLocation) {
        const currentOrigin = selectedEndpoint(action.currentLocation, true);
        if (currentOrigin.value) {
          return calculateRoute(replaceEndpoint(next, 'origin', currentOrigin), action.departureAt);
        }
      }
      const shortcut = { destination: next.destination.value, departureAt: action.departureAt };
      if (origin.lookup.kind === 'details') {
        return { ...next, origin: { ...origin, lookup: { ...origin.lookup, shortcut } } };
      }
      const locating = reduceLocation(next, { type: 'locate', role: 'origin' });
      return {
        ...locating,
        origin: {
          ...locating.origin,
          lookup: { kind: 'geolocation', id: locating.serial, shortcut },
        },
      };
    }
    case 'swap-locations':
      if (state.destinationLocked || !origin.value || !destination.value) return state;
      return invalidateRoute({ ...state, origin: destination, destination: origin });
    case 'set-preference':
      return state.preference === action.preference ? state : invalidateRoute({ ...state, preference: action.preference });
    case 'set-travel-mode':
      return state.travelMode === action.travelMode ? state : invalidateRoute({ ...state, travelMode: action.travelMode,
        preference: action.travelMode === 'walking' && !isMobility(state.preference) ? 'fastest' : state.preference });
    case 'set-arrival-input':
      return state.arrivalInput === action.value ? state : invalidateRoute({ ...state, arrivalInput: action.value });
    case 'submit-route':
      return calculateRoute(state, action.departureAt);
    case 'route-succeeded': {
      if (route.kind !== 'loading' || route.id !== action.id) return state;
      const index = state.requestedAlternative;
      const alternatives = state.destinationLocked
        ? action.alternatives.map((itinerary) => ({
          ...itinerary,
          keyPoints: itinerary.keyPoints.map((point) =>
            point.role === 'destination' ? { ...point, name: route.destination.name } : point),
        }))
        : action.alternatives;
      return {
        ...state,
        route: {
          kind: 'success',
          departureAt: action.departureAt,
          alternatives,
          selectedAlternative: Number.isInteger(index) && alternatives[index] ? index : 0,
          selectedStep: null,
          ...(route.arrivalAt && { arrivalAt: route.arrivalAt }),
          ...(action.providerCoverage && { providerCoverage: action.providerCoverage }),
        },
      };
    }
    case 'route-failed':
      if (route.kind !== 'loading' || route.id !== action.id) return state;
      return { ...state, route: { kind: 'error', message: action.message } };
    case 'leave-google': {
      if (route.kind !== 'success') return state;
      const selected = route.alternatives[route.selectedAlternative];
      const local = route.alternatives.filter(item => !item.metadata.dataVersion.startsWith('google-'));
      if (local.length === route.alternatives.length) return state;
      if (!local.includes(selected)) {
        // Walking uses the selected basemap's provider, so requesting the
        // path again in 3D cannot switch the user back to Google.
        if (!action.browsing || state.travelMode === 'walking') return calculateRoute(state, action.departureAt);
        // A preview is handled by the renderer. If there is no independent
        // alternative, the original result must stay on its provider map.
        if (!local.length) return state;
        return { ...state, route: { ...route, alternatives: local, selectedAlternative: 0, selectedStep: null } };
      }
      return { ...state, route: { ...route, alternatives: local, selectedAlternative: local.indexOf(selected) } };
    }
    case 'cancel-route':
      return route.kind === 'loading' ? { ...state, route: { kind: 'idle' } } : state;
    case 'retry-route':
      return route.kind === 'idle' || route.kind === 'error' ? calculateRoute(state, action.departureAt) : state;
    case 'select-alternative':
      if (route.kind !== 'success' || !Number.isInteger(action.index) || !route.alternatives[action.index]) return state;
      if (route.selectedAlternative === action.index) return state;
      return { ...state, route: { ...route, selectedAlternative: action.index, selectedStep: null } };
    case 'select-step': {
      if (route.kind !== 'success' || !Number.isInteger(action.index)
        || !route.alternatives[route.selectedAlternative]?.steps[action.index]) return state;
      const selectedStep = route.selectedStep === action.index ? null : action.index;
      return { ...state, route: { ...route, selectedStep } };
    }
  }
}
