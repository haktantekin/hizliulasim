import type { Coordinate, RoutePreference, RouteTravelMode, TransitConnection, TransitManifest, TransitMode,
  TransitTransfer } from './contracts.ts';
import { getServiceContext, isServiceActive, serviceTimeToEpochMs, type ServiceDay } from './service-calendar.ts';
import { loadSnapshotTransferGraph, stopTimetableBucket, streamSnapshotConnections, TransitSnapshotError,
  type LoadedSnapshot } from './snapshot-source.ts';
import { createTransferCandidateLoader, estimateWalk } from './spatial.ts';
import { changedEdges } from '../iett-static/network-edges.ts';

export interface RouterLimits {
  horizonSeconds: number;
  maxBuckets: number;
  /** Unique transfer and endpoint stop-grid shard paths. */
  maxTransferShards: number | null;
  maxBoardings: number;
  maxLabelsPerStop: number | null;
  maxTotalLabels: number;
  maxAlternatives: number;
  wallTimeMs: number | null;
}

export const DEFAULT_ROUTER_LIMITS: Readonly<RouterLimits> = Object.freeze({
  horizonSeconds: 6 * 3600,
  maxBuckets: 32,
  maxTransferShards: null,
  maxBoardings: 4,
  maxLabelsPerStop: null,
  maxTotalLabels: 100_000,
  maxAlternatives: 3,
  wallTimeMs: null,
});

const hourSeconds = 3600;
const hourMs = hourSeconds * 1000;
const maxServiceHours = 72;
const maxDominatedHistoryVariants = 8;
const hashId = /^[a-f0-9]{64}$/;
const { boardingBufferSeconds, transferBufferSeconds } = estimateWalk(0);
const preferences = ['fastest', 'less-walking', 'fewer-transfers'] as const;
const allTransitModes = ['bus', 'metro', 'tram', 'rail', 'ferry', 'funicular', 'cable_car', 'minibus'] as const;
type VehicleMode = Exclude<TransitMode, 'walking'>;

export function getAllowedTransitModes(travelMode: RouteTravelMode): ReadonlySet<VehicleMode> {
  if (travelMode === 'walking') return new Set();
  if (travelMode === 'bus') return new Set(['bus', 'minibus']);
  if (travelMode === 'metro') return new Set(['metro', 'tram', 'rail', 'funicular', 'cable_car']);
  if (travelMode === 'minibus') return new Set(['minibus']);
  return new Set(allTransitModes);
}

export interface StopWalk {
  stopId: string;
  distanceMeters: number;
  walkingSeconds: number;
}

export interface RouterQuery {
  departureAt: Date;
  origin: Coordinate;
  destination: Coordinate;
  access: readonly StopWalk[];
  egress: readonly StopWalk[];
  /** Vehicle modes enforced while expanding topology edges, not after route selection. */
  allowedModes?: ReadonlySet<VehicleMode>;
  preference?: RoutePreference;
  limits?: Partial<RouterLimits>;
}

export interface DatedConnection {
  day: ServiceDay;
  connection: TransitConnection;
}

export interface RouterInput extends RouterQuery {
  connections: readonly DatedConnection[];
  /** Directed transfer edges for the pure scan. The async coordinator loads its own verified edges. */
  transfers?: readonly TransitTransfer[];
}

interface SegmentTime {
  departureEpochMs: number;
  arrivalEpochMs: number;
}

type WalkSegment = SegmentTime & { kind: 'walk'; distanceMeters: number; walkingSeconds: number } & (
  | { role: 'access'; fromCoordinate: Coordinate; toStopId: string }
  | { role: 'transfer'; fromStopId: string; toStopId: string; evidence: TransitTransfer['evidence'] }
  | { role: 'egress'; fromStopId: string; toCoordinate: Coordinate }
);

type Vehicle = Pick<TransitConnection, 'tripId' | 'routeId' | 'serviceId' | 'patternId' | 'shapeId' | 'directionId'
  | 'headsign' | 'durationSecondsEstimated'>;

type AlightingCandidate = { stopId: string; arrivalEpochMs: number };

type RideSegment = SegmentTime & Vehicle & {
  kind: 'ride';
  currentPath?: boolean;
  serviceDate: string;
  stopIds: string[];
  alightingOptions?: { previous?: AlightingCandidate; next?: AlightingCandidate };
} & Pick<TransitConnection, 'fromStopId' | 'toStopId' | 'stopSequence' | 'arrivalStopSequence'>;

export type JourneySegment = WalkSegment | RideSegment;

export interface ArrivalLabel {
  readonly index: number;
  readonly stopId: string;
  readonly arrivalEpochMs: number;
  readonly readyEpochMs: number;
  readonly boardings: number;
  readonly walkingSeconds: number;
  readonly predecessor: number | null;
  readonly segment: JourneySegment;
}

export interface RouterState {
  readonly labels: readonly ArrivalLabel[];
}

type RouteBudget = 'buckets' | 'transfer-shards' | 'stop-labels' | 'total-labels' | 'timeout';

/** Data unavailable and integrity failures surface as TransitSnapshotError. */
export type RouterResult = { status: 'ok'; journeys: JourneySegment[][] }
  | { status: 'no-route' }
  | { status: 'budget-exceeded'; budget: RouteBudget };

export type SnapshotRouterResult = RouterResult & {
  diagnostics: {
    connectionBuckets: number;
    connectionShards: number;
    /** Unique transfer and endpoint stop-grid shard reads started. */
    transferShards: number;
    /** Present for schema-v2 searches after its compact transfer graph is validated. */
    transferGraphLoaded?: boolean;
  };
};

class BudgetExceeded extends Error {
  readonly budget: RouteBudget;

  constructor(budget: RouteBudget) {
    super(budget);
    this.budget = budget;
  }
}

function budgetResult(error: unknown): RouterResult {
  if (!(error instanceof BudgetExceeded)) throw error;
  return { status: 'budget-exceeded', budget: error.budget };
}

function routerLimits(overrides: Partial<RouterLimits> = {}): RouterLimits {
  const limits = { ...DEFAULT_ROUTER_LIMITS };
  const boundedKeys = [
    'horizonSeconds', 'maxBuckets', 'maxBoardings', 'maxTotalLabels', 'maxAlternatives',
  ] as const;
  for (const key of boundedKeys) {
    const override = overrides[key];
    if (override === undefined) continue;
    if (!Number.isSafeInteger(override) || override < 1 || override > limits[key]) {
      throw new RangeError(`Invalid transit router limit: ${key}`);
    }
    limits[key] = override;
  }
  for (const key of ['maxTransferShards', 'maxLabelsPerStop', 'wallTimeMs'] as const) {
    const override = overrides[key];
    if (override === undefined) continue;
    if (override !== null && (!Number.isSafeInteger(override) || override < 1)) {
      throw new RangeError(`Invalid transit router limit: ${key}`);
    }
    limits[key] = override;
  }
  return limits;
}

function compareIds(first: string, second: string): number {
  return first < second ? -1 : first === second ? 0 : 1;
}

function tripKey(serviceDate: string, tripId: string): string {
  return `${serviceDate}\0${tripId}`;
}

function sameVehicle(first: Vehicle, second: Vehicle): boolean {
  return first.tripId === second.tripId && first.headsign === second.headsign
    && first.serviceId === second.serviceId && first.routeId === second.routeId && first.patternId === second.patternId
    && first.shapeId === second.shapeId && first.directionId === second.directionId;
}

export function reconstructJourney(label: ArrivalLabel, state: RouterState): JourneySegment[] {
  const chain: JourneySegment[] = [];
  for (let current: ArrivalLabel | undefined = label; current;
    current = current.predecessor === null ? undefined : state.labels[current.predecessor]) {
    chain.push(current.segment);
  }

  return mergeJourneySegments(chain);
}

function mergeJourneySegments(reverseChain: JourneySegment[]): JourneySegment[] {
  const journey: JourneySegment[] = [];
  for (const segment of reverseChain.reverse()) {
    const last = journey.at(-1);
    if (last?.kind === 'ride' && segment.kind === 'ride' && last.serviceDate === segment.serviceDate && sameVehicle(last, segment)
      && last.toStopId === segment.fromStopId && last.arrivalStopSequence === segment.stopSequence) {
      if (last.toStopId !== segment.toStopId) last.stopIds.push(segment.toStopId);
      last.toStopId = segment.toStopId;
      last.arrivalStopSequence = segment.arrivalStopSequence;
      last.arrivalEpochMs = segment.arrivalEpochMs;
      last.durationSecondsEstimated ||= segment.durationSecondsEstimated;
    } else {
      journey.push(segment.kind === 'ride' ? { ...segment, stopIds: [...segment.stopIds] } : segment);
    }
  }
  return journey;
}

function journeyKey(journey: JourneySegment[]): string {
  return JSON.stringify(journey.map((segment) => {
    if (segment.kind === 'ride') return [segment.serviceDate, segment.tripId, segment.stopSequence, segment.arrivalStopSequence];
    if (segment.role === 'access') return ['access', segment.toStopId];
    if (segment.role === 'egress') return ['egress', segment.fromStopId];
    return ['transfer', segment.fromStopId, segment.toStopId];
  }));
}

function compareMetrics(first: readonly number[], second: readonly number[], preference: RoutePreference): number {
  const time = first[0] - second[0];
  const walking = first[1] - second[1];
  const boardings = first[2] - second[2];
  switch (preference) {
    case 'less-walking': return walking || boardings || time;
    case 'fewer-transfers': return boardings || time || walking;
    case 'fastest': return time || walking || boardings;
  }
}

export function rankJourneys(journeys: JourneySegment[][], preference: RoutePreference): JourneySegment[][] {
  const ranked = journeys.map((journey) => {
    let walking = 0;
    let boardings = 0;
    for (const segment of journey) {
      if (segment.kind === 'walk') walking += segment.walkingSeconds;
      else boardings++;
    }
    return { journey, key: journeyKey(journey), metrics: [journey.at(-1)?.arrivalEpochMs ?? Infinity, walking, boardings] };
  });
  return ranked.sort((a, b) => compareMetrics(a.metrics, b.metrics, preference) || compareIds(a.key, b.key))
    .map(({ journey }) => journey);
}

function dominates(first: ArrivalLabel, second: ArrivalLabel): boolean {
  return first.arrivalEpochMs <= second.arrivalEpochMs && first.readyEpochMs <= second.readyEpochMs
    && first.walkingSeconds <= second.walkingSeconds && first.boardings <= second.boardings;
}

function retainLabel<T extends ArrivalLabel>(frontier: T[], label: T, cap: number | null,
  canDominate: (first: T, second: T) => boolean = dominates): boolean {
  if (frontier.some((other) => canDominate(other, label))) return false;
  for (let i = frontier.length - 1; i >= 0; i--) {
    if (canDominate(label, frontier[i])) frontier.splice(i, 1);
  }
  if (cap !== null && frontier.length >= cap) throw new BudgetExceeded('stop-labels');
  frontier.push(label);
  return true;
}

function pruneMetricDominatedHistories<T extends ArrivalLabel>(frontier: T[]): void {
  const skyline = new Set(frontier.filter((label, index) => !frontier.some((other, otherIndex) => {
    if (index === otherIndex || !dominates(other, label)) return false;
    const equivalent = dominates(label, other);
    return !equivalent || otherIndex < index;
  })));
  let exceptions = 0;
  for (let index = frontier.length - 1; index >= 0; index--) {
    const label = frontier[index];
    if (skyline.has(label)) continue;
    exceptions++;
    if (exceptions > maxDominatedHistoryVariants) frontier.splice(index, 1);
  }
}

export interface ConnectionInstance extends SegmentTime {
  serviceDate: string;
  connection: TransitConnection;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isIntegerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isConnection(value: unknown): value is TransitConnection {
  if (!isRecord(value)) return false;
  const { departure, arrival, tripId, routeId, serviceId, serviceClass, directionId, headsign, patternId, shapeId,
    fromStopId, toStopId, stopSequence, arrivalStopSequence, pickupType, dropOffType } = value;
  const maxTime = maxServiceHours * hourSeconds - 1;
  return isIntegerBetween(departure, 0, maxTime) && isIntegerBetween(arrival, departure, maxTime)
    && isId(tripId) && isId(routeId) && isId(serviceId) && isId(fromStopId) && isId(toStopId)
    && typeof serviceClass === 'string' && hashId.test(serviceClass)
    && typeof patternId === 'string' && hashId.test(patternId) && typeof shapeId === 'string' && hashId.test(shapeId)
    && (directionId === '' || directionId === '0' || directionId === '1') && typeof headsign === 'string'
    && isIntegerBetween(stopSequence, 0, Number.MAX_SAFE_INTEGER - 1)
    && isIntegerBetween(arrivalStopSequence, stopSequence + 1, Number.MAX_SAFE_INTEGER)
    && isIntegerBetween(pickupType, 0, 3) && isIntegerBetween(dropOffType, 0, 3)
    && (value.mode === undefined || allTransitModes.includes(value.mode as VehicleMode))
    && (value.durationSecondsEstimated === undefined || typeof value.durationSecondsEstimated === 'boolean');
}

function instantiate(connection: TransitConnection, day: ServiceDay): ConnectionInstance {
  return {
    serviceDate: day.serviceDate, connection,
    departureEpochMs: serviceTimeToEpochMs(day, connection.departure), arrivalEpochMs: serviceTimeToEpochMs(day, connection.arrival),
  };
}

function rideSegment({ serviceDate, departureEpochMs, arrivalEpochMs, connection }: ConnectionInstance): RideSegment {
  const { tripId, routeId, serviceId, patternId, shapeId, directionId, headsign, fromStopId, toStopId,
    stopSequence, arrivalStopSequence, durationSecondsEstimated } = connection;
  return {
    kind: 'ride', serviceDate, departureEpochMs, arrivalEpochMs, tripId, routeId, serviceId, patternId, shapeId, directionId, headsign,
    fromStopId, toStopId, stopSequence, arrivalStopSequence, durationSecondsEstimated,
    stopIds: fromStopId === toStopId ? [fromStopId] : [fromStopId, toStopId],
  };
}

function compareConnections(first: ConnectionInstance, second: ConnectionInstance): number {
  const a = first.connection;
  const b = second.connection;
  return first.departureEpochMs - second.departureEpochMs || first.arrivalEpochMs - second.arrivalEpochMs
    || compareIds(first.serviceDate, second.serviceDate) || compareIds(a.tripId, b.tripId) || a.stopSequence - b.stopSequence
    || compareIds(a.fromStopId, b.fromStopId) || compareIds(a.toStopId, b.toStopId);
}

function compareWalks(first: StopWalk, second: StopWalk): number {
  return first.walkingSeconds - second.walkingSeconds || first.distanceMeters - second.distanceMeters
    || compareIds(first.stopId, second.stopId);
}

function assertStopWalk(walk: StopWalk): void {
  if (!isId(walk.stopId) || !Number.isSafeInteger(walk.walkingSeconds) || walk.walkingSeconds < 0
    || !Number.isFinite(walk.distanceMeters) || walk.distanceMeters < 0) throw new RangeError('Invalid stop walk');
}

interface RideProgress {
  readonly startEpochMs: number;
  readonly moved: boolean;
}

interface ScanLabel extends ArrivalLabel {
  readonly ride: RideProgress | null;
  readonly parent: ScanLabel | null;
}

class ConnectionScan {
  readonly departureEpochMs: number;
  readonly endEpochMs: number;
  readonly hasEndpoints: boolean;
  private readonly input: RouterQuery;
  private readonly limits: RouterLimits;
  private readonly reverse: boolean;
  private readonly byStop = new Map<string, ScanLabel[]>();
  private readonly onboard = new Map<string, ScanLabel[]>();
  private readonly destinations: ScanLabel[] = [];
  private readonly egress = new Map<string, StopWalk>();
  private readonly transfers = new Map<string, TransitTransfer[]>();
  private readonly minimumEgressWalking: number;
  private readonly minimumWalking: number;
  private nextLabelIndex = 0;
  private readonly rootReferences = new Map<ScanLabel, number>();

  constructor(input: RouterQuery, limits: RouterLimits, reverseEndEpochMs?: number) {
    this.input = input;
    this.limits = limits;
    this.reverse = reverseEndEpochMs !== undefined;
    this.departureEpochMs = input.departureAt.getTime();
    this.endEpochMs = reverseEndEpochMs ?? this.departureEpochMs + limits.horizonSeconds * 1000;
    if (!Number.isFinite(this.departureEpochMs) || !Number.isFinite(new Date(this.endEpochMs).getTime())) {
      throw new RangeError('Invalid transit departure time');
    }

    for (const walk of [...input.egress].sort(compareWalks)) {
      assertStopWalk(walk);
      if (!this.egress.has(walk.stopId)) this.egress.set(walk.stopId, walk);
    }
    const access = [...input.access].sort(compareWalks);
    this.minimumEgressWalking = this.egress.values().next().value?.walkingSeconds ?? Infinity;
    this.minimumWalking = (access[0]?.walkingSeconds ?? Infinity) + this.minimumEgressWalking;
    this.hasEndpoints = access.length > 0 && this.egress.size > 0;

    const boardingBufferMs = this.reverse ? 0 : boardingBufferSeconds * 1000;
    for (const walk of access) {
      assertStopWalk(walk);
      const arrival = this.departureEpochMs + walk.walkingSeconds * 1000;
      if (arrival + boardingBufferMs >= this.endEpochMs) continue;
      const segment: WalkSegment = {
        kind: 'walk', role: 'access', fromCoordinate: input.origin, toStopId: walk.stopId,
        departureEpochMs: this.departureEpochMs, arrivalEpochMs: arrival,
        distanceMeters: walk.distanceMeters, walkingSeconds: walk.walkingSeconds,
      };
      const label = this.addLabel(walk.stopId, arrival + boardingBufferMs, 0, walk.walkingSeconds, null, segment);
      this.retainAtStop(label);
    }
  }

  addTransfers(transfers: readonly TransitTransfer[]): void {
    const touched = new Set<TransitTransfer[]>();
    for (const transfer of transfers) {
      const walk = estimateWalk(transfer.distanceMeters);
      if (!Number.isSafeInteger(transfer.seconds) || transfer.seconds < walk.walkingSeconds + walk.transferBufferSeconds
        || transfer.fromStopId === transfer.toStopId) throw new TransitSnapshotError('INVALID_SHARD');
      const edges = this.transfers.get(transfer.fromStopId) ?? [];
      if (!edges.some((edge) => edge.toStopId === transfer.toStopId)) edges.push(transfer);
      this.transfers.set(transfer.fromStopId, edges);
      touched.add(edges);
    }
    for (const edges of touched) edges.sort((a, b) => compareIds(a.toStopId, b.toStopId));
  }

  private createLabel(stopId: string, readyEpochMs: number, boardings: number, walkingSeconds: number,
    predecessor: ArrivalLabel | null, segment: JourneySegment, ride: RideProgress | null = null,
  ): ScanLabel {
    const parent = predecessor as ScanLabel | null;
    return {
      index: this.nextLabelIndex++, stopId, arrivalEpochMs: segment.arrivalEpochMs, readyEpochMs,
      boardings, walkingSeconds, predecessor: predecessor?.index ?? null, segment, ride, parent,
    };
  }

  private replaceRoots(previous: readonly ScanLabel[], next: readonly ScanLabel[]): void {
    for (const label of previous) {
      const references = this.rootReferences.get(label)! - 1;
      if (references === 0) this.rootReferences.delete(label);
      else this.rootReferences.set(label, references);
    }
    for (const label of next) this.rootReferences.set(label, (this.rootReferences.get(label) ?? 0) + 1);
    if (this.rootReferences.size > this.limits.maxTotalLabels) throw new BudgetExceeded('total-labels');
  }

  private addLabel(stopId: string, readyEpochMs: number, boardings: number, walkingSeconds: number,
    predecessor: ArrivalLabel | null, segment: JourneySegment, ride: RideProgress | null = null): ScanLabel {
    return this.createLabel(stopId, readyEpochMs, boardings, walkingSeconds, predecessor, segment, ride);
  }

  private retainAtStop(label: ScanLabel): boolean {
    const frontier = this.byStop.get(label.stopId) ?? [];
    const previous = [...frontier];
    retainLabel(frontier, label, this.limits.maxLabelsPerStop, this.dominatesForContinuation);
    pruneMetricDominatedHistories(frontier);
    const retained = frontier.includes(label);
    this.byStop.set(label.stopId, frontier);
    this.replaceRoots(previous, frontier);
    return retained;
  }

  private static labelStops(label: ScanLabel): readonly string[] {
    return label.segment.kind === 'ride' ? label.segment.stopIds : [label.stopId];
  }

  private readonly dominatesForContinuation = (first: ScanLabel, second: ScanLabel): boolean => {
    if (!dominates(first, second)) return false;
    const visited = new Set<string>();
    const trips = new Set<string>();
    for (let label: ScanLabel | null = second; label; label = label.parent) {
      for (const stopId of ConnectionScan.labelStops(label)) visited.add(stopId);
      if (label.segment.kind === 'ride') trips.add(tripKey(label.segment.serviceDate, label.segment.tripId));
    }
    for (let label: ScanLabel | null = first; label; label = label.parent) {
      // Once the chains meet, all remaining history is shared.
      if (label.index === second.index) return true;
      if (ConnectionScan.labelStops(label).some((stopId) => !visited.has(stopId)) || (label.segment.kind === 'ride'
        && !trips.has(tripKey(label.segment.serviceDate, label.segment.tripId)))) return false;
    }
    return true;
  };

  private canVisit(parent: ArrivalLabel, stopId: string | undefined, boarding?: ConnectionInstance): boolean {
    for (let label: ScanLabel | null = parent as ScanLabel; label; label = label.parent) {
      if ((stopId !== undefined && ConnectionScan.labelStops(label).includes(stopId))
        || (boarding && label.segment.kind === 'ride'
        && label.segment.serviceDate === boarding.serviceDate && label.segment.tripId === boarding.connection.tripId)) return false;
    }
    return true;
  }

  private considerEgress(parent: ArrivalLabel): void {
    const walk = this.egress.get(parent.stopId);
    if (!walk) return;
    const departure = parent.arrivalEpochMs + (this.reverse ? boardingBufferSeconds * 1000 : 0);
    const arrival = departure + walk.walkingSeconds * 1000;
    if (arrival > this.endEpochMs) return;
    const walkingSeconds = parent.walkingSeconds + walk.walkingSeconds;
    if (this.destinations.some((label) => label.arrivalEpochMs <= arrival
      && label.walkingSeconds <= walkingSeconds && label.boardings <= parent.boardings)) return;
    const segment: WalkSegment = {
      kind: 'walk', role: 'egress', fromStopId: parent.stopId, toCoordinate: this.input.destination,
      departureEpochMs: departure, arrivalEpochMs: arrival,
      distanceMeters: walk.distanceMeters, walkingSeconds: walk.walkingSeconds,
    };
    const label = this.addLabel(parent.stopId, arrival, parent.boardings, walkingSeconds, parent, segment);
    const previous = [...this.destinations];
    retainLabel(this.destinations, label, null);
    this.replaceRoots(previous, this.destinations);
  }

  alight(label: ScanLabel): boolean {
    this.considerEgress(label);
    return this.retainAtStop(label);
  }

  expandAccessTransfers(): void {
    // The forward scan permits one foot transfer from the last ride to the final walk.
    for (const label of [...this.byStop.values()].flat()) this.expandTransfers(label);
  }

  expandTransfers(label: ScanLabel): void {
    for (const edge of this.transfers.get(label.stopId) ?? []) {
      const arrival = label.arrivalEpochMs + edge.seconds * 1000;
      if (arrival > this.endEpochMs || !this.canVisit(label, edge.toStopId)) continue;
      const walkingSeconds = estimateWalk(edge.distanceMeters).walkingSeconds;
      const segment: WalkSegment = {
        kind: 'walk', role: 'transfer', fromStopId: edge.fromStopId, toStopId: edge.toStopId, evidence: edge.evidence,
        departureEpochMs: label.arrivalEpochMs, arrivalEpochMs: arrival, distanceMeters: edge.distanceMeters, walkingSeconds,
      };
      const transferred = this.addLabel(edge.toStopId, arrival, label.boardings, label.walkingSeconds + walkingSeconds, label, segment);
      if (!this.reverse) this.considerEgress(transferred);
      this.retainAtStop(transferred);
    }
  }

  advance(instance: ConnectionInstance): ScanLabel[] {
    const { connection, serviceDate, departureEpochMs, arrivalEpochMs } = instance;
    const { tripId, fromStopId, toStopId, stopSequence } = connection;
    const stationary = fromStopId === toStopId;
    if (departureEpochMs < this.departureEpochMs || arrivalEpochMs > this.endEpochMs) return [];
    // A consecutive entry at the current stop advances the trip sequence without a physical revisit.
    const nextStop = stationary ? undefined : toStopId;

    const key = tripKey(serviceDate, tripId);
    const continuation = this.onboard.get(key) ?? [];
    const candidates: { parent: ScanLabel; boardings: number; ride: RideProgress }[] = [];
    for (const label of continuation) {
      const last = label.segment;
      if (label.ride && last.kind === 'ride' && label.stopId === fromStopId && last.arrivalStopSequence === stopSequence
        && label.arrivalEpochMs <= departureEpochMs && sameVehicle(last, connection) && this.canVisit(label, nextStop)) {
        candidates.push({ parent: label, boardings: label.boardings,
          ride: { startEpochMs: label.ride.startEpochMs, moved: label.ride.moved || !stationary } });
      }
    }
    if (connection.pickupType === 0) {
      for (const label of this.byStop.get(fromStopId) ?? []) {
        if (label.boardings < this.limits.maxBoardings && label.readyEpochMs <= departureEpochMs
          && this.canVisit(label, nextStop, instance)) {
          candidates.push({ parent: label, boardings: label.boardings + 1,
            ride: { startEpochMs: departureEpochMs, moved: !stationary } });
        }
      }
    }

    if (candidates.length === 0) {
      this.onboard.delete(key);
      this.replaceRoots(continuation, []);
      return [];
    }
    const staged: ScanLabel[] = [];
    const hasPositiveDuration = (label: ScanLabel) => label.ride !== null && label.arrivalEpochMs > label.ride.startEpochMs;
    for (const { parent, boardings, ride } of candidates) {
      const edge = rideSegment(instance);
      const previousRide = parent.segment.kind === 'ride' && parent.ride !== null
        && parent.segment.serviceDate === serviceDate && sameVehicle(parent.segment, connection)
        && parent.segment.toStopId === connection.fromStopId
        && parent.segment.arrivalStopSequence === connection.stopSequence ? parent.segment : undefined;
      const segment: RideSegment = previousRide ? {
        ...previousRide,
        toStopId: edge.toStopId,
        arrivalStopSequence: edge.arrivalStopSequence,
        durationSecondsEstimated: Boolean(previousRide.durationSecondsEstimated || edge.durationSecondsEstimated),
        arrivalEpochMs: edge.arrivalEpochMs,
        stopIds: previousRide.toStopId === edge.toStopId
          ? [...previousRide.stopIds]
          : [...previousRide.stopIds, edge.toStopId],
      } : edge;
      const predecessor = previousRide ? parent.parent : parent;
      const label = this.createLabel(toStopId, arrivalEpochMs + transferBufferSeconds * 1000,
        boardings, parent.walkingSeconds, predecessor, segment, ride);
      // A rider needs both movement and elapsed time before an alighting can enter a journey.
      retainLabel(staged, label, candidates.length, (first, second) =>
        (first.ride?.moved || !second.ride?.moved) && (!hasPositiveDuration(second) || hasPositiveDuration(first))
        && this.dominatesForContinuation(first, second));
    }
    const next = staged;
    if (this.limits.maxLabelsPerStop !== null && next.length > this.limits.maxLabelsPerStop) {
      throw new BudgetExceeded('stop-labels');
    }
    this.onboard.set(key, next);
    this.replaceRoots(continuation, next);
    return connection.dropOffType === 0 ? next.filter((label) => label.ride?.moved && hasPositiveDuration(label)) : [];
  }

  canImprove(nextDepartureEpochMs: number): boolean {
    if (!this.hasEndpoints || nextDepartureEpochMs > this.endEpochMs) return false;
    // A later arrival cannot improve a route already at the walking and boarding lower bounds.
    return !this.destinations.some((label) => label.arrivalEpochMs <= nextDepartureEpochMs
      && label.walkingSeconds === this.minimumWalking && label.boardings === 1);
  }

  canImproveWithReverseTransfer(label: ArrivalLabel): boolean {
    // After this transfer a reverse path still needs another ride and the origin boarding buffer and walk.
    const earliestCompletion = label.arrivalEpochMs
      + (transferBufferSeconds + boardingBufferSeconds + this.minimumEgressWalking) * 1000;
    const minimumWalking = label.walkingSeconds + this.minimumEgressWalking;
    return label.boardings < this.limits.maxBoardings && earliestCompletion <= this.endEpochMs
      && !this.destinations.some((destination) => destination.arrivalEpochMs <= earliestCompletion
        && destination.walkingSeconds <= minimumWalking && destination.boardings <= label.boardings + 1);
  }

  result(): RouterResult {
    if (this.destinations.length === 0) return { status: 'no-route' };
    const candidates = this.destinations.map((label) => {
      const chain: JourneySegment[] = [];
      for (let current: ScanLabel | null = label; current; current = current.parent) chain.push(current.segment);
      return mergeJourneySegments(chain);
    });
    const choices = new Set<JourneySegment[]>();
    const seen = new Set<string>();
    const add = (journey: JourneySegment[]) => {
      const key = journeyKey(journey);
      if (choices.size >= this.limits.maxAlternatives || seen.has(key)) return;
      seen.add(key);
      choices.add(journey);
    };
    // Keep the leading option for each preference before filling spare slots by arrival time.
    const fastest = rankJourneys(candidates, 'fastest');
    for (const preference of preferences) add(preference === 'fastest' ? fastest[0] : rankJourneys(candidates, preference)[0]);
    for (const journey of fastest) add(journey);
    return { status: 'ok', journeys: rankJourneys([...choices], this.input.preference ?? 'fastest') };
  }
}

export function scanTransitConnections(input: RouterInput): RouterResult {
  const limits = routerLimits(input.limits);
  try {
    const scan = new ConnectionScan(input, limits);
    scan.addTransfers(input.transfers ?? []);
    const instances = input.connections.map(({ day, connection }) => {
      if (!isConnection(connection)) throw new TransitSnapshotError('INVALID_SHARD');
      return instantiate(connection, day);
    }).sort(compareConnections);
    let previous: ConnectionInstance | undefined;
    for (const instance of instances) {
      if (!scan.canImprove(instance.departureEpochMs)) break;
      if (!previous || compareConnections(previous, instance) !== 0) {
        for (const label of scan.advance(instance)) {
          if (scan.alight(label)) scan.expandTransfers(label);
        }
      }
      previous = instance;
    }
    return scan.result();
  } catch (error) {
    return budgetResult(error);
  }
}

interface Bucket {
  classId: string;
  hour: number;
  path: string;
  day: ServiceDay;
  startEpochMs: number;
}

function selectBuckets(manifest: TransitManifest, departure: number, end: number, checkTime: () => void): Bucket[] {
  const start = getServiceContext(new Date(departure), manifest);
  const finish = getServiceContext(new Date(end), manifest);
  const days = new Map([...start.serviceDays, ...finish.serviceDays].map((day) => [day.serviceDate, day]));
  const selected: Bucket[] = [];
  for (const day of days.values()) {
    const context = { ...start, serviceDays: [day] };
    const firstHour = Math.max(0, Math.floor((departure - day.anchorEpochMs) / hourMs));
    const lastHour = Math.min(maxServiceHours - 1, Math.floor((end - day.anchorEpochMs) / hourMs));
    for (const [classId, { serviceIds }] of Object.entries(manifest.indexes.serviceClasses)) {
      checkTime();
      if (serviceIds.length === 0 || !isServiceActive(serviceIds[0], context, day.serviceDate)) continue;
      for (let hour = firstHour; hour <= lastHour; hour++) {
        const key = `${classId}-${String(hour).padStart(2, '0')}`;
        const path = manifest.indexes.connectionBuckets[key];
        if (path) selected.push({ classId, hour, path, day, startEpochMs: day.anchorEpochMs + hour * hourMs });
      }
    }
  }
  return selected.sort((a, b) => a.startEpochMs - b.startEpochMs || compareIds(a.path, b.path)
    || compareIds(a.day.serviceDate, b.day.serviceDate));
}

/** The scan needs every bucket at the first start time before it can process departures. */
export function getStartupConnectionPaths(manifest: TransitManifest, departureAt: Date, overrides: Partial<RouterLimits>,
  checkTime: () => void): string[] {
  const { horizonSeconds, maxBuckets } = routerLimits(overrides);
  const departure = departureAt.getTime();
  const buckets = selectBuckets(manifest, departure, departure + horizonSeconds * 1000, checkTime);
  const firstStart = buckets[0]?.startEpochMs;
  const paths = new Set<string>();
  for (const bucket of buckets.slice(0, maxBuckets)) {
    if (bucket.startEpochMs !== firstStart) break;
    paths.add(bucket.path);
  }
  return [...paths];
}

function arriveByWindow(earliest: Date, arrivalAt: Date, limits: RouterLimits): { start: number; end: number } {
  const end = arrivalAt.getTime();
  const start = Math.max(earliest.getTime(), end - limits.horizonSeconds * 1000);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new RangeError('Invalid transit arrival window');
  return { start, end };
}

/** Preflight the latest dated departure buckets before starting a backward scan. */
export function getArriveByConnectionPaths(manifest: TransitManifest, earliest: Date, arrivalAt: Date,
  overrides: Partial<RouterLimits>, checkTime: () => void): string[] {
  const limits = routerLimits(overrides);
  const { start, end } = arriveByWindow(earliest, arrivalAt, limits);
  if (start >= end) return [];
  const buckets = selectBuckets(manifest, start, end, checkTime).reverse();
  const latestStart = buckets[0]?.startEpochMs;
  return [...new Set(buckets.slice(0, limits.maxBuckets)
    .filter((bucket) => bucket.startEpochMs === latestStart).map(({ path }) => path))];
}

function selectTopologyBuckets(manifest: TransitManifest, departureAt: Date, overrides: Partial<RouterLimits>,
  checkTime: () => void): Bucket[] {
  const limits = routerLimits(overrides);
  let context = getServiceContext(departureAt, manifest);
  const { start, end } = manifest.serviceDateRange;
  const expired = context.serviceDate > end;
  if (expired) {
    // Only the timetable-independent planner can reuse the network. Use civil dates
    // so departures just after midnight in Istanbul still pick the right weekday.
    const weekMs = 7 * 24 * hourMs;
    const requested = Date.parse(context.serviceDate);
    const reference = requested - Math.ceil((requested - Date.parse(end)) / weekMs) * weekMs;
    if (reference < Date.parse(start)) return [];
    context = getServiceContext(new Date(reference + 12 * hourMs), manifest);
  }
  const day = context.serviceDays.find((candidate) => candidate.serviceDate === context.serviceDate);
  if (!day) return [];
  const representativeTime = day.anchorEpochMs + 10 * hourMs;
  const buckets = selectBuckets(manifest, representativeTime, representativeTime + hourMs - 1, checkTime)
    .filter((bucket) => {
      if (!expired) return true;
      // Don't project a one-off exception, an overnight carryover or a retired service.
      const { calendar } = manifest.indexes.serviceClasses[bucket.classId];
      return bucket.day.serviceDate === day.serviceDate && calendar.weekdays[day.weekdayIndex] === 1
        && calendar.startDate !== null && calendar.startDate <= day.serviceDate && calendar.endDate === end;
    });
  const firstStart = buckets[0]?.startEpochMs;
  return buckets.filter((bucket) => bucket.startEpochMs === firstStart).slice(0, limits.maxBuckets);
}

/** A representative daytime bucket supplies a schedule-independent route topology. */
export function getTopologyConnectionPaths(manifest: TransitManifest, departureAt: Date,
  overrides: Partial<RouterLimits>, checkTime: () => void): string[] {
  return [...new Set(selectTopologyBuckets(manifest, departureAt, overrides, checkTime).map(({ path }) => path))];
}

function compareProducerConnections(first: TransitConnection, second: TransitConnection): number {
  return first.departure - second.departure || first.arrival - second.arrival
    // PHP strcmp orders UTF-8 bytes, including trip IDs containing supplementary characters.
    || (first.tripId === second.tripId ? 0 : Buffer.compare(Buffer.from(first.tripId), Buffer.from(second.tripId)))
    || first.stopSequence - second.stopSequence;
}

function connectionValidator(bucket: Bucket, manifest: TransitManifest, checkTime: () => void) {
  const indexes = manifest.indexes;
  const context = { calendars: indexes, serviceDays: [bucket.day], serviceDate: bucket.day.serviceDate,
    localDepartureSeconds: bucket.day.departureSeconds, departureEpochMs: bucket.startEpochMs };
  const serviceIds = new Set<string>();
  let previousRecord: TransitConnection | undefined;
  return (value: unknown) => {
    checkTime();
    const record = value as TransitConnection;
    if (!isConnection(record) || record.serviceClass !== bucket.classId || Math.floor(record.departure / hourSeconds) !== bucket.hour
      || (manifest.schemaVersion === 2 && record.mode === undefined)
      || !Object.hasOwn(indexes.stops, record.fromStopId) || !Object.hasOwn(indexes.stops, record.toStopId)
      || !Object.hasOwn(indexes.routes, record.routeId) || !Object.hasOwn(indexes.patterns, record.patternId)
      || !Object.hasOwn(indexes.shapes, record.shapeId) || !Object.hasOwn(indexes.calendarRules, record.serviceId)
      || indexes.calendarRules[record.serviceId] !== bucket.classId) throw new TransitSnapshotError('INVALID_SHARD');
    if (!serviceIds.has(record.serviceId)) {
      if (!isServiceActive(record.serviceId, context, bucket.day.serviceDate)) throw new TransitSnapshotError('INVALID_SHARD');
      serviceIds.add(record.serviceId);
    }
    if (previousRecord && compareProducerConnections(previousRecord, record) >= 0) {
      throw new TransitSnapshotError('INVALID_SHARD');
    }
    previousRecord = record;
    return record;
  };
}

function bucketValidator(bucket: Bucket, manifest: TransitManifest, checkTime: () => void) {
  const validate = connectionValidator(bucket, manifest, checkTime);
  return (value: unknown) => instantiate(validate(value), bucket.day);
}

async function* streamBucket(snapshot: LoadedSnapshot, bucket: Bucket, manifest: TransitManifest,
  checkTime: () => void): AsyncGenerator<ConnectionInstance> {
  const validate = bucketValidator(bucket, manifest, checkTime);
  let records = 0;
  for await (const value of streamSnapshotConnections(snapshot, bucket.path, { checkTime })) {
    records++;
    yield validate(value);
  }
  if (records === 0) throw new TransitSnapshotError('INVALID_SHARD');
}

export type ScheduleBucket = Bucket;

export function scheduledBuckets(manifest: TransitManifest, start: number, end: number, checkTime: () => void) {
  return selectBuckets(manifest, start, end, checkTime).filter(bucket => manifest.schemaVersion !== 2
    || manifest.indexes.serviceClasses[bucket.classId].serviceIds.some(id => id.startsWith('iett:')));
}

/** Always validate the entire source, including unrelated rows and the tail after the fourth match. */
export async function* validatedBoardings(snapshot: LoadedSnapshot, bucket: Bucket, checkTime: () => void) {
  const validate = connectionValidator(bucket, snapshot.manifest, checkTime);
  let records = 0;
  for await (const batch of streamSnapshotConnections(snapshot, bucket.path, { checkTime, batches: true })) {
    const rows: TransitConnection[] = [];
    records += batch.length;
    for (const value of batch) {
      const row = validate(value);
      if (row.pickupType === 0 && (snapshot.manifest.schemaVersion !== 2 || row.routeId.startsWith('iett:'))) rows.push(row);
    }
    if (rows.length) yield rows;
  }
  if (records === 0) throw new TransitSnapshotError('INVALID_SHARD');
  checkTime();
}

/** Read boarding departures from the dated schedule without running the journey planner. */
export async function* streamScheduledStopDepartures(snapshot: LoadedSnapshot, stopIds: ReadonlySet<string>,
  from: Date, until: Date, checkTime: () => void, readBucket: (startsAt: number) => boolean): AsyncGenerator<ConnectionInstance> {
  const start = from.getTime();
  const end = until.getTime();
  const { manifest } = snapshot;
  const buckets = scheduledBuckets(manifest, start, end, checkTime);
  const singleStopId = stopIds.size === 1 ? stopIds.values().next().value : undefined;
  for (const bucket of buckets) {
    checkTime();
    if (!readBucket(bucket.startEpochMs)) break;

    // Reuse a whole validated hour for a single stop, never a time-filtered answer or a location query.
    const cache = singleStopId === undefined ? undefined
      : stopTimetableBucket(snapshot, bucket.path, bucket.day.serviceDate, singleStopId);
    const cached = cache?.read();
    if (cached) {
      for (const row of cached) {
        checkTime();
        const instance = instantiate(row, bucket.day);
        if (instance.departureEpochMs >= start && instance.departureEpochMs <= end) yield instance;
      }
      continue;
    }

    let rows: string[] | undefined = cache ? [] : undefined;
    let characters = 0;
    for await (const batch of validatedBoardings(snapshot, bucket, checkTime)) {
      for (const connection of batch) {
        if (!stopIds.has(connection.fromStopId)) continue;
        const instance = instantiate(connection, bucket.day);
        const { departureEpochMs } = instance;
        if (rows) {
          const row = JSON.stringify(connection);
          characters += row.length + 1;
          if (characters > 128 * 1024) rows = undefined;
          else rows.push(row);
        }
        if (departureEpochMs >= start && departureEpochMs <= end) yield instance;
      }
    }
    if (rows) cache?.store(rows);
  }
}

export interface SnapshotRouterOptions {
  /** Allow changing vehicles at the same stop, without cross-platform walks. */
  sameStopTransfersOnly?: boolean;
  /** Monotonic milliseconds. Useful for deterministic deadline tests. */
  clock?: () => number;
  /** Keeps a smaller caller budget in force throughout the scan. */
  checkTime?: () => void;
  /** Optional caller-owned counters that remain available if a shard read fails. */
  diagnostics?: SnapshotRouterResult['diagnostics'];
}

async function runSnapshotRouter(limits: RouterLimits,
  { clock = () => performance.now(), checkTime: checkRequestTime,
    diagnostics = { connectionBuckets: 0, connectionShards: 0, transferShards: 0 } }: SnapshotRouterOptions,
  run: (checkTime: () => void, diagnostics: SnapshotRouterResult['diagnostics']) => Promise<RouterResult>,
): Promise<SnapshotRouterResult> {
  const wallTimeMs = limits.wallTimeMs;
  const deadline = wallTimeMs === null ? null : clock() + wallTimeMs;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const checkTime = () => {
    checkRequestTime?.();
    if (expired || (deadline !== null && clock() >= deadline)) throw new BudgetExceeded('timeout');
  };

  try {
    if (wallTimeMs === null) return { ...await run(checkTime, diagnostics), diagnostics };
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(new BudgetExceeded('timeout'));
      }, wallTimeMs);
    });
    return { ...await Promise.race([run(checkTime, diagnostics), timeout]), diagnostics };
  } catch (error) {
    if (expired || (deadline !== null && clock() >= deadline)) {
      return { status: 'budget-exceeded', budget: 'timeout', diagnostics };
    }
    return { ...budgetResult(error), diagnostics };
  } finally {
    clearTimeout(timer);
  }
}

function createTransferNeighborhoodReader(snapshot: LoadedSnapshot, limits: RouterLimits, checkTime: () => void,
  diagnostics: SnapshotRouterResult['diagnostics'], direction: 'outgoing' | 'incoming' = 'outgoing') {
  const loadedTransferCells = new Set<string>();
  const coveredCenters = new Set<string>();
  const incoming = direction === 'incoming';
  const radius = incoming ? 1 : 2;
  const transferReadPaths = new Set<string>();
  const readTransfers = createTransferCandidateLoader(snapshot, (path) => {
    checkTime();
    if (transferReadPaths.has(path)) return;
    if (limits.maxTransferShards !== null && transferReadPaths.size >= limits.maxTransferShards) {
      throw new BudgetExceeded('transfer-shards');
    }
    transferReadPaths.add(path);
    diagnostics.transferShards = transferReadPaths.size;
  });
  let stopsByGridPath: Map<string, string[]> | undefined;
  let cellsByGridPath: Map<string, string> | undefined;

  return (gridPath: string): Promise<TransitTransfer[]> | undefined => {
    if (incoming ? coveredCenters.has(gridPath) : loadedTransferCells.has(gridPath)) return;
    if (!stopsByGridPath) {
      stopsByGridPath = new Map<string, string[]>();
      cellsByGridPath = new Map(Object.entries(snapshot.manifest.indexes.stopGrid).map(([cell, path]) => [path, cell]));
      for (const [id, path] of Object.entries(snapshot.manifest.indexes.stops)) {
        checkTime();
        const ids = stopsByGridPath.get(path) ?? [];
        ids.push(id);
        stopsByGridPath.set(path, ids);
      }
    }
    checkTime();
    // Incoming edges can originate in any adjacent cell, including across an already-read center.
    // Outgoing transfers keep the existing outer ring read-ahead.
    const [latitude, longitude] = cellsByGridPath!.get(gridPath)!.split('_').map(Number);
    const paths: string[] = [];
    for (let latitudeOffset = -radius; latitudeOffset <= radius; latitudeOffset++) {
      for (let longitudeOffset = -radius; longitudeOffset <= radius; longitudeOffset++) {
        const cell = `${latitude + latitudeOffset}_${longitude + longitudeOffset}`;
        const path = snapshot.manifest.indexes.stopGrid[cell];
        if (path && !loadedTransferCells.has(path)) paths.push(path);
      }
    }
    if (incoming) coveredCenters.add(gridPath);
    if (paths.length === 0) return;
    for (const path of paths) loadedTransferCells.add(path);
    return readTransfers(paths.flatMap((path) => stopsByGridPath!.get(path)!));
  };
}

function validateTripSuccessor(previous: TransitConnection, next: TransitConnection): void {
  if (previous.arrival > next.departure || previous.arrivalStopSequence !== next.stopSequence
    || previous.toStopId !== next.fromStopId || !sameVehicle(previous, next)) {
    throw new TransitSnapshotError('INVALID_SHARD');
  }
}

/** Route against the captured version, loading only the next relevant connection bucket(s). */
export function routeTransitSnapshot(snapshot: LoadedSnapshot, input: RouterQuery,
  options: SnapshotRouterOptions = {}): Promise<SnapshotRouterResult> {
  const limits = routerLimits(input.limits);

  return runSnapshotRouter(limits, options, async (checkTime, diagnostics) => {
    checkTime();
    const scan = new ConnectionScan(input, limits);
    if (!scan.hasEndpoints) return scan.result();
    const buckets = selectBuckets(snapshot.manifest, scan.departureEpochMs, scan.endEpochMs, checkTime);
    const previousByTrip = new Map<string, TransitConnection>();
    const connectionReadPaths = new Set<string>();
    const readTransferNeighborhood = options.sameStopTransfersOnly ? undefined
      : createTransferNeighborhoodReader(snapshot, limits, checkTime, diagnostics);

    interface BucketCursor {
      iterator: AsyncIterator<unknown[]>;
      batch: unknown[];
      index: number;
      validate: ReturnType<typeof bucketValidator>;
      current: ConnectionInstance;
    }

    const active: BucketCursor[] = [];

    function validateTripContinuity(instance: ConnectionInstance) {
      const record = instance.connection;
      const key = tripKey(instance.serviceDate, record.tripId);
      const previous = previousByTrip.get(key);
      if (previous) validateTripSuccessor(previous, record);
      previousByTrip.set(key, record);
    }

    async function advanceBatch(cursor: BucketCursor) {
      const next = await cursor.iterator.next();
      checkTime();
      if (next.done) active.splice(active.indexOf(cursor), 1);
      else {
        cursor.batch = next.value;
        cursor.index = 0;
        cursor.current = cursor.validate(cursor.batch[0]);
      }
    }

    async function drainBefore(exclusiveEnd: number, routeConnections: boolean) {
      while (true) {
        checkTime();
        let cursor: BucketCursor | undefined;
        for (const candidate of active) {
          if (candidate.current.departureEpochMs >= exclusiveEnd) continue;
          if (!cursor || compareConnections(candidate.current, cursor.current) < 0) cursor = candidate;
        }
        if (!cursor) return;

        const instance = cursor.current;
        validateTripContinuity(instance);
        if (routeConnections && instance.departureEpochMs >= scan.departureEpochMs
          && instance.departureEpochMs <= scan.endEpochMs && scan.canImprove(instance.departureEpochMs)) {
          const alighted = scan.advance(instance);
          const expandable = alighted.filter((label) => scan.alight(label));
          if (expandable.length > 0 && instance.arrivalEpochMs < scan.endEpochMs
            && scan.canImprove(instance.arrivalEpochMs)) {
            const gridPath = snapshot.manifest.indexes.stops[instance.connection.toStopId];
            const transfers = readTransferNeighborhood?.(gridPath);
            if (transfers) {
              const edges = await transfers;
              checkTime();
              scan.addTransfers(edges);
            }
            for (const label of expandable) scan.expandTransfers(label);
          }
        }
        if (++cursor.index < cursor.batch.length) cursor.current = cursor.validate(cursor.batch[cursor.index]);
        else await advanceBatch(cursor);
      }
    }

    // Historical offsets can shift one dated bucket across another bucket's boundary.
    // Open equal-start buckets together, then merge their streams in absolute time order.
    let index = 0;
    while (index < buckets.length) {
      checkTime();
      const groupStart = buckets[index].startEpochMs;
      if (!scan.canImprove(groupStart)) {
        // The old materializing reader had already validated every opened shard. Preserve
        // that fail-closed behavior while avoiding route work that cannot improve a result.
        await drainBefore(Infinity, false);
        break;
      }

      while (index < buckets.length && buckets[index].startEpochMs === groupStart) {
        if (diagnostics.connectionBuckets >= limits.maxBuckets) throw new BudgetExceeded('buckets');
        const bucket = buckets[index++];
        diagnostics.connectionBuckets++;
        if (!connectionReadPaths.has(bucket.path)) {
          connectionReadPaths.add(bucket.path);
          diagnostics.connectionShards = connectionReadPaths.size;
        }
        const iterator = streamSnapshotConnections(snapshot, bucket.path, { checkTime, batches: true });
        const validate = bucketValidator(bucket, snapshot.manifest, checkTime);
        const first = await iterator.next();
        checkTime();
        if (first.done) throw new TransitSnapshotError('INVALID_SHARD');
        active.push({ iterator, validate, batch: first.value, index: 0, current: validate(first.value[0]) });
      }

      const nextStart = buckets[index]?.startEpochMs ?? Infinity;
      await drainBefore(nextStart, true);
    }

    if (index >= buckets.length) await drainBefore(Infinity, true);
    const result = scan.result();
    checkTime();
    return result;
  });
}

const reverseSequence = (sequence: number) => Number.MAX_SAFE_INTEGER - sequence;

function reverseConnection(instance: ConnectionInstance, deadline: number): ConnectionInstance {
  const { connection } = instance;
  return {
    serviceDate: instance.serviceDate,
    departureEpochMs: deadline - instance.arrivalEpochMs,
    arrivalEpochMs: deadline - instance.departureEpochMs,
    connection: {
      ...connection,
      fromStopId: connection.toStopId, toStopId: connection.fromStopId,
      stopSequence: reverseSequence(connection.arrivalStopSequence), arrivalStopSequence: reverseSequence(connection.stopSequence),
      pickupType: connection.dropOffType, dropOffType: connection.pickupType,
    },
  };
}

function restoreJourney(reversed: JourneySegment[], deadline: number): JourneySegment[] {
  const journey: JourneySegment[] = [];
  for (const segment of [...reversed].reverse()) {
    const departureEpochMs = deadline - segment.arrivalEpochMs;
    const arrivalEpochMs = deadline - segment.departureEpochMs;
    if (segment.kind === 'ride') {
      journey.push({ ...segment, departureEpochMs, arrivalEpochMs,
        fromStopId: segment.toStopId, toStopId: segment.fromStopId, stopIds: [...segment.stopIds].reverse(),
        stopSequence: reverseSequence(segment.arrivalStopSequence), arrivalStopSequence: reverseSequence(segment.stopSequence) });
      continue;
    }
    const { distanceMeters, walkingSeconds } = segment;
    if (segment.role === 'egress') {
      journey.push({ kind: 'walk', role: 'access', fromCoordinate: segment.toCoordinate, toStopId: segment.fromStopId,
        departureEpochMs, arrivalEpochMs, distanceMeters, walkingSeconds });
      continue;
    }
    // Use the available slack as waiting time at a boarding stop, not before a walk.
    const start = journey.at(-1)!.arrivalEpochMs;
    const times = { departureEpochMs: start, arrivalEpochMs: start + (arrivalEpochMs - departureEpochMs) };
    journey.push(segment.role === 'transfer'
      ? { kind: 'walk', role: 'transfer', fromStopId: segment.toStopId, toStopId: segment.fromStopId,
        evidence: segment.evidence, ...times, distanceMeters, walkingSeconds }
      : { kind: 'walk', role: 'egress', fromStopId: segment.toStopId, toCoordinate: segment.fromCoordinate,
        ...times, distanceMeters, walkingSeconds });
  }
  return journey;
}

/** Find the latest origin departure using published service dates and scheduled connection times. */
export function routeTransitArriveBy(snapshot: LoadedSnapshot, input: RouterQuery & { arrivalAt: Date },
  options: SnapshotRouterOptions = {}): Promise<SnapshotRouterResult> {
  const limits = routerLimits(input.limits);
  return runSnapshotRouter(limits, options, async (checkTime, diagnostics) => {
    checkTime();
    const { start, end } = arriveByWindow(input.departureAt, input.arrivalAt, limits);
    if (start >= end || !input.access.length || !input.egress.length) return { status: 'no-route' };
    const buckets = selectBuckets(snapshot.manifest, start, end, checkTime).reverse();
    if (!buckets.length) return { status: 'no-route' };
    const scan = new ConnectionScan({ ...input, departureAt: new Date(0),
      origin: input.destination, destination: input.origin, access: input.egress, egress: input.access }, limits, end - start);
    const readTransferNeighborhood = createTransferNeighborhoodReader(snapshot, limits, checkTime, diagnostics, 'incoming');
    const addReverseTransfers = (transfers: readonly TransitTransfer[]) => scan.addTransfers(transfers.map((edge) => ({
      ...edge, fromStopId: edge.toStopId, toStopId: edge.fromStopId,
    })));

    function readTransferEdges(stopId: string): Promise<TransitTransfer[]> | undefined {
      const path = snapshot.manifest.indexes.stops[stopId];
      return snapshot.manifest.schemaVersion === 1 && path ? readTransferNeighborhood(path) : undefined;
    }

    if (snapshot.manifest.schemaVersion === 2) {
      const transfers = await loadSnapshotTransferGraph(snapshot);
      checkTime();
      diagnostics.transferGraphLoaded = true;
      addReverseTransfers(transfers);
    } else {
      for (const walk of input.egress) {
        const edges = readTransferEdges(walk.stopId);
        if (edges) {
          const transfers = await edges;
          checkTime();
          addReverseTransfers(transfers);
        }
      }
    }
    scan.expandAccessTransfers();

    const nextByTrip = new Map<string, TransitConnection>();
    const connectionPaths = new Set<string>();
    const pending: ConnectionInstance[] = [];
    let index = 0;

    async function drainFrom(inclusiveStart: number, routeConnections: boolean) {
      pending.sort((a, b) => compareConnections(b, a));
      let consumed = 0;
      while (consumed < pending.length && pending[consumed].departureEpochMs >= inclusiveStart) {
        checkTime();
        const instance = pending[consumed++];
        const { connection } = instance;
        const key = tripKey(instance.serviceDate, connection.tripId);
        const next = nextByTrip.get(key);
        if (next) validateTripSuccessor(connection, next);
        nextByTrip.set(key, connection);

        const canBoardInWindow = instance.departureEpochMs >= start && instance.arrivalEpochMs <= end;
        if (!routeConnections || !canBoardInWindow || !scan.canImprove(end - instance.departureEpochMs)
          || (input.allowedModes && !input.allowedModes.has(connection.mode ?? 'bus'))) continue;
        const alighted = scan.advance(reverseConnection(instance, end)).filter((label) => scan.alight(label))
          .filter((label) => scan.canImproveWithReverseTransfer(label));
        if (alighted.length === 0) continue;
        const edges = readTransferEdges(connection.fromStopId);
        if (edges) {
          const transfers = await edges;
          checkTime();
          addReverseTransfers(transfers);
        }
        for (const label of alighted) scan.expandTransfers(label);
      }
      pending.splice(0, consumed);
    }

    // Any trip used after an edge in the forward journey departs at or after that edge arrives.
    // Descending departure order therefore works with existing buckets, even for overtaking trips.
    while (index < buckets.length) {
      checkTime();
      const groupStart = buckets[index].startEpochMs;
      if (!scan.canImprove(end - (groupStart + hourMs))) break;
      while (index < buckets.length && buckets[index].startEpochMs === groupStart) {
        if (diagnostics.connectionBuckets >= limits.maxBuckets) throw new BudgetExceeded('buckets');
        const bucket = buckets[index++];
        diagnostics.connectionBuckets++;
        connectionPaths.add(bucket.path);
        diagnostics.connectionShards = connectionPaths.size;
        for await (const connection of streamBucket(snapshot, bucket, snapshot.manifest, checkTime)) pending.push(connection);
      }
      // Historic offset changes can overlap consecutive bucket ranges. Keep only the overlapping records.
      const nextEnd = index < buckets.length ? buckets[index].startEpochMs + hourMs : -Infinity;
      await drainFrom(nextEnd, true);
    }
    await drainFrom(-Infinity, false);
    const result = scan.result();
    checkTime();
    return result.status === 'ok' ? { ...result, journeys: result.journeys.map((journey) => restoreJourney(journey, end)) }
      : result;
  });
}

interface TopologyEdge {
  connection: TransitConnection;
  durationSeconds: number;
  regularDropOff: boolean;
}

interface TransitTopology {
  updated: ReadonlySet<string>;
  outgoing: ReadonlyMap<string, readonly TopologyEdge[]>;
  representatives: ReadonlyMap<string, TransitConnection>;
  transfers: ReadonlyMap<string, readonly TransitTransfer[]>;
}

interface TopologyRideTransition {
  kind: 'ride';
  previous: TopologyState;
  edge: TopologyEdge;
  departureSeconds: number;
  arrivalSeconds: number;
}

interface TopologyTransferTransition {
  kind: 'transfer';
  previous: TopologyState;
  transfer: TransitTransfer;
  departureSeconds: number;
  arrivalSeconds: number;
}

type TopologyTransition = TopologyRideTransition | TopologyTransferTransition;

interface TopologyState {
  key: string;
  stopId: string;
  patternId: string | null;
  sequence: number;
  canAlight: boolean;
  changeBuffered: boolean;
  boardings: number;
  elapsedSeconds: number;
  walkingSeconds: number;
  access: StopWalk;
  transition: TopologyTransition | null;
}

interface TopologyDestination {
  state: TopologyState;
  egress: StopWalk;
}

const topologyCache = new Map<string, Promise<TransitTopology>>();

function compareTopologyCost(first: Pick<TopologyState, 'elapsedSeconds' | 'walkingSeconds' | 'boardings'>,
  second: Pick<TopologyState, 'elapsedSeconds' | 'walkingSeconds' | 'boardings'>,
  preference: RoutePreference): number {
  const time = first.elapsedSeconds - second.elapsedSeconds;
  const walking = first.walkingSeconds - second.walkingSeconds;
  const boardings = first.boardings - second.boardings;
  return preference === 'less-walking' ? walking || boardings || time
    : preference === 'fewer-transfers' ? boardings || time || walking
      : time || walking || boardings;
}

class TopologyQueue {
  private readonly values: TopologyState[] = [];
  private readonly compare: (first: TopologyState, second: TopologyState) => number;

  constructor(compare: (first: TopologyState, second: TopologyState) => number) {
    this.compare = compare;
  }

  get size(): number { return this.values.length; }

  push(value: TopologyState): void {
    let index = this.values.push(value) - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.compare(this.values[parent], value) <= 0) break;
      this.values[index] = this.values[parent];
      index = parent;
    }
    this.values[index] = value;
  }

  pop(): TopologyState | undefined {
    const first = this.values[0];
    const last = this.values.pop();
    if (!first || !last || this.values.length === 0) return first;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      if (left >= this.values.length) break;
      const right = left + 1;
      const child = right < this.values.length && this.compare(this.values[right], this.values[left]) < 0 ? right : left;
      if (this.compare(last, this.values[child]) <= 0) break;
      this.values[index] = this.values[child];
      index = child;
    }
    this.values[index] = last;
    return first;
  }
}

function topologyStateKey(stopId: string, patternId: string | null, sequence: number, boardings: number): string {
  return `${stopId}\0${patternId ?? ''}\0${sequence}\0${boardings}`;
}

async function loadTransitTopology(snapshot: LoadedSnapshot, buckets: readonly Bucket[], checkTime: () => void,
  diagnostics: SnapshotRouterResult['diagnostics']): Promise<TransitTopology> {
  const key = JSON.stringify([snapshot.pointer.manifestSha256, snapshot.network?.revision,
    snapshot.routingPilot?.revision, ...buckets.map(({ path }) => path)]);
  if (snapshot.manifest.schemaVersion === 2 || snapshot.routingPilot?.transfers.length) diagnostics.transferGraphLoaded = true;
  const cached = topologyCache.get(key);
  if (cached) return cached;

  const loading = (async () => {
    const outgoing = new Map<string, Map<string, TopologyEdge>>();
    const representatives = new Map<string, TransitConnection>();
    const transferEdges = await loadSnapshotTransferGraph(snapshot);
    checkTime();
    const transfers = new Map<string, TransitTransfer[]>();
    for (const transfer of transferEdges) {
      const edges = transfers.get(transfer.fromStopId) ?? [];
      edges.push(transfer);
      transfers.set(transfer.fromStopId, edges);
    }
    for (const edges of transfers.values()) edges.sort((first, second) => compareIds(first.toStopId, second.toStopId));
    function edgeKey(connection: TransitConnection) {
      return `${connection.patternId}\0${connection.stopSequence}\0${connection.arrivalStopSequence}\0${connection.toStopId}`;
    }
    function addConnection(connection: TransitConnection) {
      const representative = representatives.get(connection.patternId);
      if (!representative || compareIds(connection.tripId, representative.tripId) < 0) {
        representatives.set(connection.patternId, connection);
      }
      const durationSeconds = Math.max(1, connection.arrival - connection.departure);
      const edges = outgoing.get(connection.fromStopId) ?? new Map<string, TopologyEdge>();
      const key = edgeKey(connection);
      const previous = edges.get(key);
      const regularDropOff = connection.dropOffType === 0 && (previous?.regularDropOff ?? true);
      if (!previous || durationSeconds < previous.durationSeconds
        || (durationSeconds === previous.durationSeconds && compareIds(connection.tripId, previous.connection.tripId) < 0)) {
        edges.set(key, { connection, durationSeconds, regularDropOff });
      } else {
        previous.regularDropOff = regularDropOff;
      }
      outgoing.set(connection.fromStopId, edges);
    }
    const paths = new Set<string>();
    for (const bucket of buckets) {
      checkTime();
      diagnostics.connectionBuckets++;
      paths.add(bucket.path);
      diagnostics.connectionShards = paths.size;
      for await (const instance of streamBucket(snapshot, bucket, snapshot.manifest, checkTime)) {
        addConnection(instance.connection);
      }
    }
    const updated = new Set<string>();
    if (snapshot.network) {
      const patterns = new Map<string, TopologyEdge[]>();
      for (const edges of outgoing.values()) for (const edge of edges.values()) {
        if (!snapshot.network.paths.has(edge.connection.routeId)) continue;
        const id = edge.connection.patternId;
        const group = patterns.get(id) ?? [];
        group.push(edge);
        patterns.set(id, group);
      }
      for (const [id, edges] of patterns) {
        checkTime();
        const changes = changedEdges(edges, snapshot.network);
        if (!changes) continue;
        updated.add(id);
        for (const { connection: c } of edges) {
          outgoing.get(c.fromStopId)!.delete(edgeKey(c));
        }
        for (const connection of changes) addConnection(connection);
      }
    }
    for (const connection of snapshot.routingPilot?.connections ?? []) addConnection(connection);
    const sorted = new Map<string, readonly TopologyEdge[]>();
    for (const [stopId, edges] of outgoing) {
      sorted.set(stopId, [...edges.values()].sort((first, second) =>
        compareIds(first.connection.patternId, second.connection.patternId)
        || first.connection.stopSequence - second.connection.stopSequence
        || first.connection.arrivalStopSequence - second.connection.arrivalStopSequence
        || compareIds(first.connection.toStopId, second.connection.toStopId)));
    }
    return { outgoing: sorted, representatives, transfers, updated };
  })();
  topologyCache.set(key, loading);
  while (topologyCache.size > 2) topologyCache.delete(topologyCache.keys().next().value!);
  try {
    return await loading;
  } catch (error) {
    if (topologyCache.get(key) === loading) topologyCache.delete(key);
    throw error;
  }
}

function isTopologyContinuation(previous: TransitConnection, next: TransitConnection): boolean {
  return previous.patternId === next.patternId && previous.routeId === next.routeId
    && previous.directionId === next.directionId && previous.toStopId === next.fromStopId
    && previous.arrivalStopSequence === next.stopSequence;
}

function adjacentTopologyAlighting(transitions: readonly TopologyTransition[], index: number, ride: TopologyRideTransition,
  topology: TransitTopology, startEpochMs: number): RideSegment['alightingOptions'] {
  const { connection } = ride.edge;
  const following = transitions[index + 1];
  if (following?.kind === 'ride' && isTopologyContinuation(connection, following.edge.connection)) return;

  const preceding = transitions[index - 1];
  const previous = preceding?.kind === 'ride' && preceding.edge.regularDropOff
    && connection.fromStopId !== connection.toStopId && isTopologyContinuation(preceding.edge.connection, connection)
    ? { stopId: preceding.edge.connection.toStopId, arrivalEpochMs: startEpochMs + preceding.arrivalSeconds * 1000 }
    : undefined;

  const candidates = (topology.outgoing.get(connection.toStopId) ?? [])
    .filter(({ connection: next }) => isTopologyContinuation(connection, next));
  const candidate = candidates.length === 1 ? candidates[0] : undefined;
  const next = candidate?.regularDropOff && candidate.connection.toStopId !== connection.toStopId
    ? { stopId: candidate.connection.toStopId, arrivalEpochMs: startEpochMs + (ride.arrivalSeconds + candidate.durationSeconds) * 1000 }
    : undefined;
  if (previous || next) return { previous, next };
}

function topologyJourney(destination: TopologyDestination, input: RouterQuery,
  topology: TransitTopology, serviceDate: string): JourneySegment[] {
  const transitions: TopologyTransition[] = [];
  for (let state: TopologyState | null = destination.state; state?.transition; state = state.transition.previous) {
    transitions.push(state.transition);
  }
  transitions.reverse();
  const start = input.departureAt.getTime();
  const accessArrival = start + destination.state.access.walkingSeconds * 1000;
  const journey: JourneySegment[] = [{
    kind: 'walk', role: 'access', fromCoordinate: input.origin, toStopId: destination.state.access.stopId,
    departureEpochMs: start, arrivalEpochMs: accessArrival, distanceMeters: destination.state.access.distanceMeters,
    walkingSeconds: destination.state.access.walkingSeconds,
  }];
  for (const [index, transition] of transitions.entries()) {
    if (transition.kind === 'transfer') {
      const transfer = transition.transfer;
      journey.push({
        kind: 'walk', role: 'transfer', fromStopId: transfer.fromStopId, toStopId: transfer.toStopId,
        departureEpochMs: start + transition.departureSeconds * 1000,
        arrivalEpochMs: start + transition.arrivalSeconds * 1000,
        distanceMeters: transfer.distanceMeters, walkingSeconds: estimateWalk(transfer.distanceMeters).walkingSeconds,
        evidence: transfer.evidence,
      });
      continue;
    }
    const edge = transition.edge.connection;
    const vehicle = topology.representatives.get(edge.patternId) ?? edge;
    const alightingOptions = adjacentTopologyAlighting(transitions, index, transition, topology, start);
    journey.push({
      kind: 'ride', serviceDate, tripId: vehicle.tripId, routeId: vehicle.routeId, serviceId: vehicle.serviceId,
      patternId: edge.patternId, shapeId: vehicle.shapeId, directionId: vehicle.directionId,
      ...(topology.updated.has(edge.patternId) ? { currentPath: true, headsign: edge.headsign } : { headsign: vehicle.headsign }),
      fromStopId: edge.fromStopId, toStopId: edge.toStopId, stopIds: [edge.fromStopId, edge.toStopId],
      stopSequence: edge.stopSequence, arrivalStopSequence: edge.arrivalStopSequence,
      durationSecondsEstimated: edge.durationSecondsEstimated,
      departureEpochMs: start + transition.departureSeconds * 1000,
      arrivalEpochMs: start + transition.arrivalSeconds * 1000,
      ...(alightingOptions && { alightingOptions }),
    });
  }
  const rideArrival = start + destination.state.elapsedSeconds * 1000;
  journey.push({
    kind: 'walk', role: 'egress', fromStopId: destination.state.stopId, toCoordinate: input.destination,
    departureEpochMs: rideArrival,
    arrivalEpochMs: rideArrival + destination.egress.walkingSeconds * 1000,
    distanceMeters: destination.egress.distanceMeters, walkingSeconds: destination.egress.walkingSeconds,
  });
  return journey;
}

function nextPilotBoarding(weeklyDepartures: readonly (readonly number[])[], days: readonly ServiceDay[],
  fromEpochMs: number, readyInSeconds: number, stopOffsetSeconds: number): number {
  let earliest = Infinity;
  for (const day of days) {
    const departures = weeklyDepartures[day.weekdayIndex];
    const firstUsable = Math.ceil((fromEpochMs - day.anchorEpochMs) / 1000 + readyInSeconds - stopOffsetSeconds);
    let left = 0;
    let right = departures.length;
    while (left < right) {
      const middle = Math.floor((left + right) / 2);
      if (departures[middle] < firstUsable) left = middle + 1;
      else right = middle;
    }
    if (left < departures.length) {
      const seconds = (day.anchorEpochMs - fromEpochMs) / 1000 + departures[left] + stopOffsetSeconds;
      earliest = Math.min(earliest, seconds);
    }
  }
  return earliest;
}

/** İETT uses representative topology; pilot patterns board at their next planned departure. */
export async function routeTransitTopology(snapshot: LoadedSnapshot, input: RouterQuery,
  { clock = () => performance.now(), checkTime: checkRequestTime,
    diagnostics = { connectionBuckets: 0, connectionShards: 0, transferShards: 0 } }: SnapshotRouterOptions = {}
): Promise<SnapshotRouterResult> {
  const limits = routerLimits(input.limits);
  const deadline = limits.wallTimeMs === null ? null : clock() + limits.wallTimeMs;
  const checkTime = () => {
    checkRequestTime?.();
    if (deadline !== null && clock() >= deadline) throw new BudgetExceeded('timeout');
  };
  try {
    const buckets = selectTopologyBuckets(snapshot.manifest, input.departureAt, limits, checkTime);
    if (buckets.length === 0 || input.access.length === 0 || input.egress.length === 0) {
      return { status: 'no-route', diagnostics };
    }
    const topology = await loadTransitTopology(snapshot, buckets, checkTime, diagnostics);
    checkTime();
    const preference = input.preference ?? 'fastest';
    const allowedModes = input.allowedModes ?? new Set<VehicleMode>(allTransitModes);
    const scheduleDays = snapshot.routingPilot ? [...new Map([
      ...getServiceContext(input.departureAt, snapshot.manifest).serviceDays,
      ...getServiceContext(new Date(input.departureAt.getTime() + 24 * hourMs), snapshot.manifest).serviceDays,
    ].map((day) => [day.serviceDate, day])).values()] : [];
    const startEpochMs = input.departureAt.getTime();
    const compare = (first: TopologyState, second: TopologyState) =>
      compareTopologyCost(first, second, preference) || compareIds(first.key, second.key);
    const queue = new TopologyQueue(compare);
    const best = new Map<string, TopologyState>();
    const destinations = new Map(input.egress.map((walk) => [walk.stopId, walk]));
    const choices = new Map<string, { destination: TopologyDestination; cost: TopologyState }>();
    let cutoff: TopologyState | undefined;
    let extraStates = 0;
    const ranked = () => [...choices.values()].sort((a, b) => compare(a.cost, b.cost));

    for (const access of input.access) {
      assertStopWalk(access);
      const key = topologyStateKey(access.stopId, null, -1, 0);
      const state: TopologyState = {
        key, stopId: access.stopId, patternId: null, sequence: -1, canAlight: true, changeBuffered: false, boardings: 0,
        elapsedSeconds: access.walkingSeconds, walkingSeconds: access.walkingSeconds, access, transition: null,
      };
      const previous = best.get(key);
      if (!previous || compare(state, previous) < 0) {
        best.set(key, state);
        queue.push(state);
      }
    }

    while (queue.size > 0) {
      checkTime();
      const state = queue.pop()!;
      if (best.get(state.key) !== state) continue;
      // Every continuation adds nonnegative cost, so the queue is a lower bound on remaining journeys.
      if (cutoff && compareTopologyCost(state, cutoff, preference) > 0) break;
      // Bound the extra work on sparse networks and retain the successful route.
      if (choices.size && (++extraStates > 8000 || best.size >= limits.maxTotalLabels - 128)) break;
      const egress = destinations.get(state.stopId);
      if (egress && state.boardings > 0 && state.canAlight) {
        const cost = { ...state, elapsedSeconds: state.elapsedSeconds + egress.walkingSeconds,
          walkingSeconds: state.walkingSeconds + egress.walkingSeconds };
        // Different alighting stops on the same sequence of lines aren't alternatives.
        const lines: string[] = [];
        for (let cursor = state; cursor.transition; cursor = cursor.transition.previous) {
          if (cursor.transition.kind !== 'ride') continue;
          const { routeId } = cursor.transition.edge.connection;
          if (routeId !== lines.at(-1)) lines.push(routeId);
        }
        const signature = JSON.stringify(lines);
        const prior = choices.get(signature);
        if (!prior || compare(cost, prior.cost) < 0) {
          choices.set(signature, { destination: { state, egress }, cost });
          cutoff = ranked()[limits.maxAlternatives - 1]?.cost;
        }
      }

      if (state.canAlight) {
        for (const transfer of topology.transfers.get(state.stopId) ?? []) {
          const elapsedSeconds = state.elapsedSeconds + transfer.seconds;
          if (elapsedSeconds > limits.horizonSeconds) continue;
          const key = topologyStateKey(transfer.toStopId, null, -1, state.boardings);
          const next: TopologyState = {
            key, stopId: transfer.toStopId, patternId: null, sequence: -1, canAlight: true, changeBuffered: true,
            boardings: state.boardings, elapsedSeconds,
            walkingSeconds: state.walkingSeconds + estimateWalk(transfer.distanceMeters).walkingSeconds,
            access: state.access,
            transition: { kind: 'transfer', previous: state, transfer,
              departureSeconds: state.elapsedSeconds, arrivalSeconds: elapsedSeconds },
          };
          const previous = best.get(key);
          if (previous && compare(previous, next) <= 0) continue;
          best.set(key, next);
          if (best.size > limits.maxTotalLabels) throw new BudgetExceeded('total-labels');
          queue.push(next);
        }
      }

      for (const edge of topology.outgoing.get(state.stopId) ?? []) {
        const connection = edge.connection;
        if (!allowedModes.has(connection.mode ?? 'bus')) continue;
        const continuing = state.patternId === connection.patternId && state.sequence === connection.stopSequence;
        if (!continuing && ((!state.canAlight && state.patternId !== null) || connection.pickupType !== 0)) continue;
        const boardings = state.boardings + (continuing ? 0 : 1);
        if (boardings > limits.maxBoardings) continue;
        const wait = continuing ? 0 : state.boardings === 0 ? boardingBufferSeconds
          : state.changeBuffered ? 0 : transferBufferSeconds;
        const readyInSeconds = state.elapsedSeconds + wait;
        const schedule = continuing ? undefined : snapshot.routingPilot?.schedules.get(connection.patternId);
        const departureSeconds = schedule
          ? nextPilotBoarding(schedule, scheduleDays, startEpochMs, readyInSeconds, connection.departure)
          : readyInSeconds;
        const elapsedSeconds = departureSeconds + edge.durationSeconds;
        if (elapsedSeconds > limits.horizonSeconds) continue;
        const key = topologyStateKey(connection.toStopId, connection.patternId,
          connection.arrivalStopSequence, boardings);
        const next: TopologyState = {
          key, stopId: connection.toStopId, patternId: connection.patternId,
          sequence: connection.arrivalStopSequence, canAlight: connection.dropOffType === 0,
          changeBuffered: false,
          boardings, elapsedSeconds, walkingSeconds: state.walkingSeconds, access: state.access,
          transition: { kind: 'ride', previous: state, edge, departureSeconds, arrivalSeconds: elapsedSeconds },
        };
        const previous = best.get(key);
        if (previous && compare(previous, next) <= 0) continue;
        best.set(key, next);
        if (best.size > limits.maxTotalLabels) throw new BudgetExceeded('total-labels');
        queue.push(next);
      }
    }

    if (!choices.size) return { status: 'no-route', diagnostics };
    const serviceDate = buckets[0].day.serviceDate;
    const journeys = ranked().slice(0, limits.maxAlternatives)
      .map(({ destination }) => topologyJourney(destination, input, topology, serviceDate));
    return { status: 'ok', journeys, diagnostics };
  } catch (error) {
    return { ...budgetResult(error), diagnostics };
  }
}
