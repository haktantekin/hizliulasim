import { getIettServiceDisplayCode } from '../iett-route-variant-codes.ts';
import { repairTurkishMojibake } from '../textEncoding.ts';
import type { Coordinate, TransitPattern, TransitRoute, TransitStop } from './contracts.ts';
import type { NearbyDeparture, NearbyDeparturesResponse } from './nearby-departures-contract.ts';
import { streamScheduledStopDepartures, type ConnectionInstance } from './router.ts';
import { getServiceContext } from './service-calendar.ts';
import { loadActiveSnapshotWithPreflight, loadSnapshotShard, TransitSnapshotError, type LoadedSnapshot } from './snapshot-source.ts';
import { findNearbyDepartureStops, getNearbyStopGridPaths, loadNearbyStopGrid } from './spatial.ts';

const departureHorizonMs = 90 * 60 * 1000;
const maxDeparturesPerStop = 4;

function matchesDeparture(first: ConnectionInstance, second: ConnectionInstance): boolean {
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

async function loadTerminalName(snapshot: LoadedSnapshot, patternId: string): Promise<string> {
  const { patterns, stops } = snapshot.manifest.indexes;
  const shard = await loadSnapshotShard<{ patterns: TransitPattern[] }>(snapshot, patterns[patternId]);
  if (!Array.isArray(shard.patterns)) throw new TransitSnapshotError('INVALID_SHARD');
  const pattern = shard.patterns.find((record) => record?.patternId === patternId);
  const terminalId = Array.isArray(pattern?.stopIds) ? pattern.stopIds.at(-1) : undefined;
  if (typeof terminalId !== 'string' || !Object.hasOwn(stops, terminalId)) throw new TransitSnapshotError('INVALID_SHARD');
  const terminal = await loadSnapshotShard<{ stops: TransitStop[] }>(snapshot, stops[terminalId]);
  if (!Array.isArray(terminal.stops)) throw new TransitSnapshotError('INVALID_SHARD');
  const name = terminal.stops.find((record) => record?.stopId === terminalId)?.name;
  if (typeof name !== 'string') throw new TransitSnapshotError('INVALID_SHARD');
  return name.trim() || 'Yön bilgisi yok';
}

export async function getNearbyDepartures(point: Coordinate, now: Date, signal: AbortSignal, stopCode?: string): Promise<NearbyDeparturesResponse> {
  const checkTime = () => signal.throwIfAborted();
  const snapshot = await loadActiveSnapshotWithPreflight(
    (manifest) => [...getNearbyStopGridPaths(manifest, [point]).values()], { signal, checkTime, scheduledRouteReads: true },
  );
  if (!getServiceContext(now, snapshot.manifest).serviceDays.length) throw new TransitSnapshotError('DATA_UNAVAILABLE');
  const grid = await loadNearbyStopGrid(snapshot, [point], checkTime);
  const nearby = findNearbyDepartureStops(point, grid, snapshot.manifest.schemaVersion, stopCode);
  if (!nearby.length) return { stops: [] };

  const schedules = new Map<string, ConnectionInstance[]>(nearby.map(({ stop }) => [stop.stopId, []]));
  const until = new Date(now.getTime() + departureHorizonMs);
  // Scan every earlier bucket and every bucket starting at the cutoff before returning the first departures.
  const readBucket = (startsAt: number) => [...schedules.values()].some((selections) => (
    selections.length < maxDeparturesPerStop || selections[maxDeparturesPerStop - 1].departureEpochMs >= startsAt
  ));
  for await (const departure of streamScheduledStopDepartures(snapshot, new Set(schedules.keys()), now, until, checkTime, readBucket)) {
    const next = schedules.get(departure.connection.fromStopId)!;
    if (next.some((item) => matchesDeparture(item, departure))) continue;
    next.push(departure);
    next.sort((a, b) => a.departureEpochMs - b.departureEpochMs);
    if (next.length > maxDeparturesPerStop) next.pop();
  }

  const lines = new Map<string, Promise<string>>();
  const terminals = new Map<string, Promise<string>>();
  async function presentDeparture(departure: ConnectionInstance): Promise<NearbyDeparture> {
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

  const stops = await Promise.all(nearby.map(async ({ stop, distanceMeters }) => {
    const departures = await Promise.all(schedules.get(stop.stopId)!.map(presentDeparture));
    const uniqueDepartures = new Map(departures.map((item) => [JSON.stringify([item.lineCode, item.direction, item.departureAt]), item]));
    return {
      stopId: stop.stopId,
      stopCode: stop.stopCode,
      name: repairTurkishMojibake(stop.name),
      coordinate: [stop.latitude, stop.longitude] as Coordinate,
      distanceMeters: Math.round(distanceMeters),
      departures: [...uniqueDepartures.values()],
    };
  }));
  checkTime();
  return { stops };
}
