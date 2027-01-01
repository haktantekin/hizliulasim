import { createHash } from 'node:crypto';
import type { TransitManifest, TransitStop } from '../transit/contracts.ts';
import type { IettNetwork } from './network.ts';
import { getStopGridCell, getNearbyStopGridCells, type StopGrid } from '../transit/spatial.ts';
import type { Coordinate } from '../transit/contracts.ts';

export interface NetworkIds {
  routesSha: string;
  stopsSha: string;
  routes: [string, string, 'D' | 'G'][];
  stops: [string, string][];
}

export interface NetworkJoin {
  revision: string;
  paths: Map<string, { ids: string[]; headsign: string; direction: '0' | '1' }>;
  stops: Map<string, TransitStop>;
  grid: Map<string, TransitStop[]>;
}

// The two small identity tables connect numeric GTFS IDs to public İETT codes.
// Never take a route mapping from a different GTFS release, even if names match.
export async function readNetworkIds(manifest: TransitManifest, prior?: NetworkIds): Promise<NetworkIds | undefined> {
  const resources = manifest.schemaVersion === 1 && manifest.source.resources;
  if (!resources || !resources.routes?.sha256 || !resources.stops?.sha256) return;
  const routesSha = resources.routes.sha256;
  const stopsSha = resources.stops.sha256;
  if (prior?.routesSha === routesSha && prior.stopsSha === stopsSha) return prior;
  async function read(key: 'stops' | 'routes') {
    const source = resources && resources[key];
    if (!source || !source.bytes || source.bytes > 5_000_000) throw new Error('Invalid table');
    const url = new URL(source.resourceUrl);
    if (url.origin !== 'https://data.ibb.gov.tr' || !url.pathname.endsWith('/download/' + key + '.csv')
      || url.username || url.password || url.search || url.hash) throw new Error('Invalid source');
    const res = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(25000) });
    if (!res.ok) throw new Error('Missing table');
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length !== source.bytes || createHash('sha256').update(bytes).digest('hex') !== source.sha256) {
      throw new Error('Different GTFS publication');
    }
    return bytes.toString('utf8').split(/\r?\n/u);
  }
  const [routeRows, stopRows] = await Promise.all([read('routes'), read('stops')]);
  const routes: NetworkIds['routes'] = [];
  const stops: NetworkIds['stops'] = [];
  for (const row of routeRows) {
    // Only the ordinary D0 pattern is described by DurakDetay, not short turns or detours.
    const match = /^(\d+);[^;]*;([^;]+);.*;([^;]+)_([GD])_D0$/u.exec(row);
    if (match && match[2] === match[3]) routes.push([match[1], match[2], match[4] === 'G' ? 'D' : 'G']);
  }
  for (const row of stopRows) {
    const match = /^(\d+);(\d{1,12});/u.exec(row);
    if (match) stops.push([match[1], match[2]]);
  }
  if (!routes.length || !stops.length) throw new Error('Unknown GTFS ID format');
  return { routesSha, stopsSha, routes, stops };
}

export function joinNetwork(network: IettNetwork, keys: NetworkIds, manifest: TransitManifest): NetworkJoin | undefined {
  const resources = manifest.schemaVersion === 1 && manifest.source.resources;
  if (!resources || resources.routes?.sha256 !== keys.routesSha || resources.stops?.sha256 !== keys.stopsSha) return;
  const ids = new Map<string, string | null>();
  for (const [id, code] of keys.stops) {
    if (Object.hasOwn(manifest.indexes.stops, id)) ids.set(code, ids.has(code) ? null : id);
  }
  const result: NetworkJoin = { revision: network.checkedAt, paths: new Map(), stops: new Map(), grid: new Map() };
  for (const [id, code, way] of keys.routes) {
    const path = network.lines.get(code)?.paths.find(p => p.direction === way);
    if (!path || !Object.hasOwn(manifest.indexes.routes, id) || path.codes.some(c => ids.get(c) === null)) continue;
    const ordered = path.codes.map(c => ids.get(c) ?? 'iett:stop:' + c);
    result.paths.set(id, { ids: ordered, direction: way === 'D' ? '0' : '1', headsign: path.headsign });
    path.codes.forEach((stopCode, i) => {
      const stopId = ordered[i];
      if (result.stops.has(stopId)) return;
      const row = network.stops.get(stopCode)!;
      const stop = { stopId, stopCode, name: row.SDURAKADI, latitude: row.YKOORDINATI, longitude: row.XKOORDINATI };
      result.stops.set(stopId, stop);
      const cell = getStopGridCell([stop.latitude, stop.longitude])!;
      const group = result.grid.get(cell) ?? [];
      group.push(stop);
      result.grid.set(cell, group);
    });
  }
  return result;
}

export function networkGrid(base: StopGrid, network: NetworkJoin, points: readonly Coordinate[]): StopGrid {
  const grid = { ...base };
  for (const cell of new Set(points.flatMap(getNearbyStopGridCells))) {
    const existing = (base[cell] ?? []).filter(stop => !network.stops.has(stop.stopId));
    grid[cell] = [...existing, ...(network.grid.get(cell) ?? [])];
  }
  return grid;
}
