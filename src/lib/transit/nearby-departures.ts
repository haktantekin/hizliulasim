import { directionKey } from './stop-directions.ts';
import { indexedBoardings, type Boarding, type HourCache, type HourSource } from './stop-hours.ts';
import { getIettServiceDisplayCode } from '../iett-route-variant-codes.ts';
import { repairTurkishMojibake } from '../textEncoding.ts';
import type { IettAlertsResult } from '../../services/iett-alerts.ts';
import { getStaticLinesByStop } from '../../services/iett-static.ts';
import type { Coordinate, TransitPattern, TransitRoute, TransitStop } from './contracts.ts';
import { currentNearbyAlertsTime, getNearbyTripCancellations } from './nearby-cancellations.ts';
import type { NearbyCancellation, NearbyDeparture, NearbyDeparturesResponse } from './nearby-departures-contract.ts';
import { streamScheduledStopDepartures } from './router.ts';
import { getServiceContext } from './service-calendar.ts';
import { weeklyStopBoard } from './weekly-stop-times.ts';
import { currentNetworkJoin } from '../iett-static/network-service.ts';
import { networkGrid } from '../iett-static/network-join.ts';
import { loadActiveSnapshotWithPreflight, loadSnapshotShard, TransitSnapshotError, type LoadedSnapshot } from './snapshot-source.ts';
import { findNearbyDepartureStops, getNearbyStopGridPaths, loadNearbyStopGrid } from './spatial.ts';

const departureHorizonMs = 90 * 60 * 1000;
const maxDeparturesPerGroup = 4;

function matchesDeparture(first: Boarding, second: Boarding): boolean {
  const a = first.connection;
  const b = second.connection;
  const firstDirection = a.headsign.trim() || a.patternId;
  const secondDirection = b.headsign.trim() || b.patternId;
  return (a.tripId === b.tripId && first.serviceDate === second.serviceDate)
    || (first.departureEpochMs === second.departureEpochMs && a.routeId === b.routeId && firstDirection === secondDirection);
}

async function loadLineCode(snapshot: LoadedSnapshot, routeId: string): Promise<string> {
  const route = await loadSnapshotShard<TransitRoute>(snapshot, snapshot.manifest.indexes.routes[routeId]);
  if (route.routeId !== routeId || typeof route.shortName !== 'string' || typeof route.longName !== 'string') {
    throw new TransitSnapshotError('INVALID_SHARD');
  }
  return route.shortName.trim() || route.longName.trim() || routeId.replace(/^iett:/u, '');
}

async function loadPattern(snapshot: LoadedSnapshot, patternId: string): Promise<TransitPattern> {
  const { patterns } = snapshot.manifest.indexes;
  const shard = await loadSnapshotShard<{ patterns: TransitPattern[] }>(snapshot, patterns[patternId]);
  if (!Array.isArray(shard.patterns)) throw new TransitSnapshotError('INVALID_SHARD');
  const pattern = shard.patterns.find((record) => record?.patternId === patternId);
  if (!pattern || !Array.isArray(pattern.stopIds)) throw new TransitSnapshotError('INVALID_SHARD');
  return pattern;
}

async function loadTerminalName(snapshot: LoadedSnapshot, patternId: string): Promise<string> {
  const { stops } = snapshot.manifest.indexes;
  const terminalId = (await loadPattern(snapshot, patternId)).stopIds.at(-1);
  if (typeof terminalId !== 'string' || !Object.hasOwn(stops, terminalId)) throw new TransitSnapshotError('INVALID_SHARD');
  const terminal = await loadSnapshotShard<{ stops: TransitStop[] }>(snapshot, stops[terminalId]);
  if (!Array.isArray(terminal.stops)) throw new TransitSnapshotError('INVALID_SHARD');
  const name = terminal.stops.find((record) => record?.stopId === terminalId)?.name;
  if (typeof name !== 'string') throw new TransitSnapshotError('INVALID_SHARD');
  return name.trim() || 'Yön bilgisi yok';
}

async function optionalWithin<T>(operation: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<null>((resolve) => { timer = setTimeout(resolve, timeoutMs, null); })]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function compareStopNames(name: string): string {
  return repairTurkishMojibake(name).trim().toLocaleLowerCase('tr-TR')
    .replaceAll('ı', 'i').normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ');
}

async function getConfirmedCancellation(snapshot: LoadedSnapshot, cancellation: NearbyCancellation, stop: TransitStop,
  scheduled: readonly Boarding[], departures: NearbyDeparture[], ambiguous: ReadonlySet<Boarding>): Promise<number | null> {
  if (compareStopNames(cancellation.origin) !== compareStopNames(stop.name)) return null;
  const indexes = departures.flatMap(({ lineCode, departureAt }, index) =>
    lineCode === cancellation.lineCode && departureAt.slice(0, 16) === cancellation.scheduledAt.slice(0, 16) ? [index] : []);
  if (indexes.length !== 1 || ambiguous.has(scheduled[indexes[0]])) return null;
  const { connection } = scheduled[indexes[0]];
  const pattern = await loadPattern(snapshot, connection.patternId);
  return pattern.routeId === connection.routeId && pattern.stopIds[0] === stop.stopId && pattern.stopIds.lastIndexOf(stop.stopId) === 0
    ? indexes[0] : null;
}

export async function getNearbyDepartures(point: Coordinate, now: Date, signal: AbortSignal, stopCode?: string,
  loadAlerts?: () => Promise<IettAlertsResult>, knownLineCodes?: readonly string[],
  onStage?: (stage: 'schedule' | 'cancellations') => void,
  onScheduled?: (result: NearbyDeparturesResponse) => void,
  hours?: { cache: HourCache; report: (source: HourSource) => void },
  groupDirections = false): Promise<NearbyDeparturesResponse> {
  const checkTime = () => signal.throwIfAborted();
  checkTime();
  const alerts = loadAlerts ? optionalWithin(Promise.resolve().then(loadAlerts).then((result) =>
    currentNearbyAlertsTime(result, now) === null ? null : result), 2_500) : null;
  const snapshot = await loadActiveSnapshotWithPreflight(
    (manifest) => [...getNearbyStopGridPaths(manifest, [point]).values()],
    { signal, checkTime, scheduledRouteReads: true, parallelPreflight: true },
  );
  const context = getServiceContext(now, snapshot.manifest);
  const expired = context.serviceDate > snapshot.manifest.serviceDateRange.end;
  if (!context.serviceDays.length && !expired) throw new TransitSnapshotError('DATA_UNAVAILABLE');
  const base = await loadNearbyStopGrid(snapshot, [point], checkTime);
  const network = expired && !snapshot.usedFallback ? currentNetworkJoin(snapshot.manifest) : undefined;
  const grid = network ? networkGrid(base, network, [point]) : base;
  const nearby = findNearbyDepartureStops(point, grid, snapshot.manifest.schemaVersion, stopCode);
  if (!nearby.length) return { stops: [] };
  onStage?.('schedule');
  const until = new Date(now.getTime() + departureHorizonMs);
  if (expired) {
    // Keep only the verified spatial index. Never roll an expired service day
    // forward or read a cached hour outside its published calendar.
    const stops = await Promise.all(nearby.map(item => weeklyStopBoard(
      item, now, until, signal, alerts, stopCode ? knownLineCodes : undefined,
      Boolean(groupDirections && stopCode), maxDeparturesPerGroup,
    )));
    checkTime();
    return { stops };
  }

  // An exact stop lookup already verified its passing lines with its coordinates. Reuse that
  // same package, but always evaluate the cancellation feed for the current request.
  const passingLines = new Map(nearby.map(({ stop }) => [stop.stopId, alerts?.then(async (result) => {
    if (!result?.data.length || !stop.stopCode || signal.aborted) return [];
    if (knownLineCodes && stop.stopCode === stopCode) return knownLineCodes;
    const lines = await optionalWithin(getStaticLinesByStop(stop.stopCode), 1_500);
    return lines?.data.map(({ hatKodu }) => hatKodu) ?? null;
  })]));

  const schedules = new Map<string, Boarding[]>(nearby.map(({ stop }) => [stop.stopId, []]));
  // A favorite is one exact platform. The first four buses may all have the same headsign.
  const byDirection = groupDirections && stopCode && nearby.length === 1 ? new Map<string, Boarding[]>() : null;
  const ambiguousDepartures = new Set<Boarding>();
  // Scan every earlier bucket and every bucket starting at the cutoff before returning the first departures.
  const readBucket = (startsAt: number) => byDirection !== null || [...schedules.values()].some((selections) => (
    selections.length < maxDeparturesPerGroup || selections[maxDeparturesPerGroup - 1].departureEpochMs >= startsAt
  ));
  const source = hours && stopCode && nearby.length === 1
    ? indexedBoardings(snapshot, nearby[0].stop.stopId, now, until, checkTime, readBucket, hours.cache, hours.report)
    : streamScheduledStopDepartures(snapshot, new Set(schedules.keys()), now, until, checkTime, readBucket);
  for await (const departure of source) {
    let next = schedules.get(departure.connection.fromStopId)!;
    if (byDirection) {
      const { routeId, headsign, patternId } = departure.connection;
      const group = JSON.stringify([routeId, directionKey(headsign) || patternId]);
      next = byDirection.get(group) ?? [];
      byDirection.set(group, next);
    }
    const duplicate = next.find((item) => matchesDeparture(item, departure));
    if (duplicate) {
      if (duplicate.connection.tripId !== departure.connection.tripId || duplicate.serviceDate !== departure.serviceDate) {
        ambiguousDepartures.add(duplicate);
      }
      continue;
    }
    next.push(departure);
    next.sort((a, b) => a.departureEpochMs - b.departureEpochMs);
    if (next.length > maxDeparturesPerGroup) next.pop();
  }

  if (byDirection) {
    schedules.set(nearby[0].stop.stopId, [...byDirection.values()].flat().sort((a, b) => a.departureEpochMs - b.departureEpochMs));
  }

  const lines = new Map<string, Promise<string>>();
  const terminals = new Map<string, Promise<string>>();
  async function presentDeparture(departure: Boarding): Promise<NearbyDeparture> {
    const { connection, departureEpochMs } = departure;
    const { routeId, patternId, headsign } = connection;
    let line = lines.get(routeId);
    if (!line) lines.set(routeId, line = loadLineCode(snapshot, routeId));
    let direction: string | Promise<string> = headsign.trim();
    if (!direction) {
      let terminal = terminals.get(patternId);
      if (!terminal) terminals.set(patternId, terminal = loadTerminalName(snapshot, patternId));
      direction = terminal;
    }
    const [lineCode, directionLabel] = await Promise.all([line, direction]);
    return { lineCode: getIettServiceDisplayCode(repairTurkishMojibake(lineCode), patternId), direction: repairTurkishMojibake(directionLabel),
      departureAt: new Date(departureEpochMs).toISOString(), source: 'scheduled' };
  }

  let pendingSchedules = nearby.length;
  const stops = await Promise.all(nearby.map(async ({ stop, distanceMeters }) => {
    const scheduled = schedules.get(stop.stopId)!;
    const departures = await Promise.all(scheduled.map(presentDeparture));
    checkTime();
    const uniqueDepartures = new Map(departures.map((item) => [JSON.stringify([item.lineCode, item.direction, item.departureAt]), item]));
    const board = {
      stopId: stop.stopId,
      stopCode: stop.stopCode,
      name: repairTurkishMojibake(stop.name),
      coordinate: [stop.latitude, stop.longitude] as Coordinate,
      distanceMeters: Math.round(distanceMeters),
      departures: [...uniqueDepartures.values()],
    };
    // Alert reads overlap the schedule. Measure only the remaining wait after all scheduled rows are ready.
    if (--pendingSchedules === 0) onStage?.('cancellations');
    if (onScheduled && alerts && nearby.length === 1 && stopCode && stop.stopCode === stopCode && board.departures.length) {
      // Confirmation mutates departures below. The preview must always remain a distinct schedule-only copy.
      onScheduled({ stops: [{ ...board, departures: (byDirection ? board.departures : board.departures.slice(0, 3)).map((row) => ({ ...row })) }] });
    }
    const alertResult = await alerts;
    checkTime();
    const additionalLines = await passingLines.get(stop.stopId);
    checkTime();
    let cancellationsUnavailable = !!loadAlerts && (!alertResult || additionalLines === null);
    const lineCodes = new Set([...departures.map(({ lineCode }) => lineCode), ...(additionalLines ?? [])]);
    const cancellations = alertResult ? getNearbyTripCancellations(alertResult, now, lineCodes) : [];
    if (cancellations.length) {
      const confirmed = await optionalWithin(Promise.all(cancellations.map((cancellation) =>
        getConfirmedCancellation(snapshot, cancellation, stop, scheduled, departures, ambiguousDepartures).catch(() => undefined))), 500);
      if (!confirmed || confirmed.includes(undefined)) cancellationsUnavailable = true;
      for (const index of confirmed ?? []) {
        if (typeof index === 'number') departures[index].cancelled = true;
      }
    }
    return {
      ...board,
      ...(cancellations.length > 0 && { cancellations }),
      ...(cancellationsUnavailable && { cancellationsUnavailable: true as const }),
    };
  }));
  checkTime();
  return { stops };
}
