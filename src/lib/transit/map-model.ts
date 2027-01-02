import type { Coordinate, TransitBoardingPoint, TransitItinerary, TransitLeg, TransitMode } from './contracts.ts';
import { getCanonicalStopHref, getModePresentation } from './presentation.ts';
import type { PlannerLocation } from './share-url.ts';
import type { WalkingTurn } from '../maps/road.ts';
import { coloredWalk, slopeBands, type WalkProfiles } from './walk-elevation.ts';
import type { WarningLayer } from './walk-access.ts';
import { sidewalkGapColor } from './mobility.ts';

type MarkerRole = TransitBoardingPoint['role'];

export interface TransitMapSegment {
  mode: TransitMode;
  coordinates: Coordinate[];
  color: string;
  dashed: boolean;
  dotted?: boolean;
  highlighted: boolean;
  slopes?: { coordinates: Coordinate[]; color: string }[];
}

// Only the renderers need individual colour runs. Keep a single logical leg
// for camera framing, landmark selection and navigation.
export function paintedSegments(model: TransitMapModel) {
  return model.segments.flatMap(({ slopes, ...segment }) =>
    slopes?.length ? slopes.map(run => ({ ...segment, ...run })) : [segment]);
}

export interface TransitMapPoint {
  role: MarkerRole;
  name: string;
  code?: string;
  action: string;
  time?: string;
  mode?: TransitMode;
  lineCode?: string;
  href?: string;
}

export interface TransitMapMarker {
  coordinate: Coordinate;
  points: TransitMapPoint[];
  highlighted: boolean;
}

export interface TransitMapModel {
  warnings?: WarningLayer;
  segments: TransitMapSegment[];
  markers: TransitMapMarker[];
  bounds: [southWest: Coordinate, northEast: Coordinate] | null;
  hasApproximateGeometry: boolean;
}

const markerActions: Record<MarkerRole, string> = {
  origin: 'Başlangıç',
  board: 'Biniş',
  alight: 'İniş',
  transfer: 'Aktarma',
  destination: 'Varış',
};

type MarkerDetails = Pick<TransitMapPoint, 'time' | 'mode' | 'lineCode'>;
type StepEvent = {
  role: 'board' | 'alight' | 'transfer';
  coordinate: Coordinate;
  stopId?: string;
  name?: string;
  details: MarkerDetails;
};

function getStepEvents({ steps }: TransitItinerary): StepEvent[] {
  return steps.flatMap<StepEvent>((step, index) => {
    const next = steps[index + 1];
    if (step.kind === 'walk') {
      const end = step.geometry.at(-1);
      return end && index > 0 && next?.kind === 'walk'
        ? [{ role: 'transfer', coordinate: end, details: { time: step.arrivalTime, mode: step.mode } }]
        : [];
    }

    const { board, alight, mode, lineCode } = step;
    const isTransfer = next?.kind === 'ride' && alight.stopId !== undefined && next.board.stopId === alight.stopId;
    return [
      { ...board, role: 'board', details: { time: step.departureTime, mode, lineCode } },
      { ...alight, role: isTransfer ? 'transfer' : 'alight', details: { time: step.arrivalTime, mode, lineCode } },
    ];
  });
}

function matchesEvent(point: TransitBoardingPoint, event: StepEvent): boolean {
  if (point.role !== event.role) return false;
  if (point.stopId !== undefined && event.stopId !== undefined) return point.stopId === event.stopId;
  return (event.name === undefined || event.name === point.name)
    && point.coordinate[0] === event.coordinate[0] && point.coordinate[1] === event.coordinate[1];
}

function buildPoints(itinerary: TransitItinerary): (TransitMapPoint & { coordinate: Coordinate })[] {
  const events = getStepEvents(itinerary);
  let nextEvent = 0;
  return itinerary.keyPoints.map((point) => {
    const { role, name, coordinate, code } = point;
    const href = getCanonicalStopHref(point.contentLink?.canonicalUrl);
    const marker = { role, name, coordinate, code, action: markerActions[role], ...(href ? { href } : {}) };

    if (role === 'origin') return { ...marker, time: itinerary.departureTime, mode: itinerary.steps[0]?.mode };
    if (role === 'destination') return { ...marker, time: itinerary.arrivalTime, mode: itinerary.steps.at(-1)?.mode };

    // Consume events in journey order so a repeated stop uses the time for that visit.
    const index = events.findIndex((event, index) => index >= nextEvent && matchesEvent(point, event));
    if (index === -1) return marker;
    nextEvent = index + 1;
    return { ...marker, ...events[index].details };
  });
}

function coordinateKey(coordinate: Coordinate): string {
  return coordinate.join(',');
}

function buildMarkers(itinerary: TransitItinerary, endpoints: Coordinate[]): TransitMapMarker[] {
  const markers = new Map<string, TransitMapMarker>();
  const highlighted = new Set(endpoints.map(coordinateKey));
  for (const { coordinate, ...point } of buildPoints(itinerary)) {
    const key = coordinateKey(coordinate);
    const marker = markers.get(key);
    if (marker) marker.points.push(point);
    else markers.set(key, { coordinate, points: [point], highlighted: highlighted.has(key) });
  }
  return [...markers.values()];
}

function stepEndpoints(step: TransitLeg | undefined): Coordinate[] {
  if (!step) return [];
  if (step.kind === 'ride') return [step.board.coordinate, step.alight.coordinate];
  const start = step.geometry[0];
  const end = step.geometry.at(-1);
  return start && end ? [start, end] : [];
}

export function getBounds(segments: TransitMapSegment[], points: Coordinate[]): TransitMapModel['bounds'] {
  let bounds: TransitMapModel['bounds'] = null;
  function extend([latitude, longitude]: Coordinate) {
    if (bounds === null) {
      bounds = [[latitude, longitude], [latitude, longitude]];
      return;
    }
    const [southWest, northEast] = bounds;
    southWest[0] = Math.min(southWest[0], latitude);
    southWest[1] = Math.min(southWest[1], longitude);
    northEast[0] = Math.max(northEast[0], latitude);
    northEast[1] = Math.max(northEast[1], longitude);
  }
  for (const segment of segments) segment.coordinates.forEach(extend);
  points.forEach(extend);
  return bounds;
}

export function buildWalkingEndpointMapModel(origin: PlannerLocation, destination: PlannerLocation): TransitMapModel {
  const endpoints = [['origin', origin], ['destination', destination]] as const;
  const markers = endpoints.map(([role, { name, latitude, longitude }]): TransitMapMarker => ({
    coordinate: [latitude, longitude],
    points: [{ role, name, action: markerActions[role], mode: 'walking' }],
    highlighted: false,
  }));
  return {
    segments: [], markers,
    bounds: getBounds([], markers.map(({ coordinate }) => coordinate)),
    hasApproximateGeometry: false,
  };
}

export function buildTransitMapModel(itinerary: TransitItinerary, selectedStep: number | null = null, turn?: WalkingTurn, profiles?: WalkProfiles, warnings?: WarningLayer): TransitMapModel {
  const segments: TransitMapSegment[] = itinerary.steps.map(({ mode, geometry, geometryQuality }, index) => ({
    mode,
    coordinates: geometry,
    color: getModePresentation(mode).color,
    dashed: geometryQuality === 'approximate',
    dotted: mode === 'walking' && geometryQuality === 'exact',
    highlighted: index === selectedStep,
  }));
  const activeSegment = selectedStep === null ? undefined : segments[selectedStep];
  const endpoints = selectedStep === null ? [] : stepEndpoints(itinerary.steps[selectedStep]);
  const markers = buildMarkers(itinerary, endpoints);
  let focusedBounds = activeSegment ? getBounds([activeSegment], endpoints) : null;
  function paint(segment: TransitMapSegment, line = segment.coordinates, start = 0, end = line.length - 1) {
    const profile = segment.dotted && profiles?.get(line);
    const leg = itinerary.steps[segments.indexOf(segment)];
    const gaps = leg?.kind === 'walk' && leg.mobility?.sidewalkGaps;
    if (gaps && gaps.length) {
      const normal = (a: number, b: number) => a === b ? [] : profile ? coloredWalk(line, profile, a, b)
        : [{ coordinates: line.slice(a, b + 1), color: segment.color }];
      segment.slopes = gaps.flatMap((gap, i) => [
        ...normal(i ? gaps[i - 1].end : 0, gap.start),
        // A missing sidewalk record must not paint over an estimated steep section.
        ...(profile && leg.kind === 'walk' && leg.mobility?.steepMeters
          ? normal(gap.start, gap.end).map(run => run.color === slopeBands[3].color
            ? run : { ...run, color: sidewalkGapColor })
          : [{ coordinates: line.slice(gap.start, gap.end + 1), color: sidewalkGapColor }]),
      ]);
      segment.slopes.push(...normal(gaps[gaps.length - 1].end, end));
    } else if (profile) segment.slopes = coloredWalk(line, profile, start, end);
    return segment;
  }
  for (const segment of segments) if (segment !== activeSegment) paint(segment);
  if (selectedStep !== null && activeSegment?.dotted && turn && turn.start >= 0 && turn.end > turn.start && turn.end < activeSegment.coordinates.length) {
    const line = activeSegment.coordinates;
    // A one-metre departure can disappear under the pin. Show the exit direction too.
    const end = turn.meters < 6 ? Math.min(turn.end + 1, line.length - 1) : turn.end;
    const coordinates = line.slice(turn.start, end + 1);
    // Split at the turn so the muted dots never fill the active line's gaps.
    const before = line.slice(0, turn.start + 1);
    const after = line.slice(end);
    const parts: TransitMapSegment[] = [];
    if (before.length > 1) parts.push({ ...activeSegment, coordinates: before, color: '#788599', highlighted: false });
    if (after.length > 1) parts.push(paint({ ...activeSegment, coordinates: after, highlighted: false }, line, end));
    const current = paint({ ...activeSegment, coordinates, highlighted: true }, line, turn.start, end);
    segments.splice(selectedStep, 1, ...parts, current);
    // For short walks show the stop as well as the current street.
    if (itinerary.steps[selectedStep].distanceMeters > 200) {
      focusedBounds = getBounds([current], []);
    }
  } else if (activeSegment) paint(activeSegment);
  if (warnings?.selected) {
    const [lat, lng] = warnings.selected.coordinate;
    focusedBounds = [[lat - 0.00034, lng - 0.00044], [lat + 0.00034, lng + 0.00044]];
  }
  return {
    ...(warnings && {warnings}),
    segments,
    markers,
    bounds: focusedBounds ?? getBounds(segments, markers.map(({ coordinate }) => coordinate)),
    hasApproximateGeometry: segments.some(({ dashed }) => dashed),
  };
}
