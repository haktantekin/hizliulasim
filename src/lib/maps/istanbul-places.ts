import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { detailDistrict } from '../../app/harita/ortakoy/district-borders.ts';
import type { MapRow } from '../../app/harita/ortakoy/groves.ts';
import groves from '../../app/harita/ortakoy/groves.json' with { type: 'json' };
import { tileBytes } from '../../app/harita/ortakoy/tree-grid.ts';
import { districts } from '../../app/harita/ortakoy/istanbul.ts';
import { archiveRoot } from './istanbul-archive.ts';
import { currentNetwork } from '../iett-static/network-service.ts';
import type { IettNetwork } from '../iett-static/network.ts';

function normal(text: string) {
  return text
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('ı', 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type Entry = { row: MapRow; key: string; code?: string; priority: number };
function entry(row: MapRow): Entry {
  const [, , type, name, meta] = row;
  const code = type === 'bus_stop' && meta && /^\d+$/.test(meta) ? meta : undefined;
  return {
    row,
    key: normal(name),
    code,
    priority: code ? 0 : meta?.startsWith('/ulasim-rehberi/') || type === 'district' ? 1 : 2,
  };
}

// Decode once per archive, server-side only. Retain no tree masks or user searches.
let index: { root: string; value: Promise<Entry[]> } | undefined;
async function readPlaces(root: string) {
  const data = await readFile(join(root, 'istanbul-details.bin'));
  const places: Entry[] = Object.entries(districts).map(([name, [lng, lat]]) =>
    entry([lng * 1e5, lat * 1e5, 'district', name]),
  );
  let n = 0;
  for (const [offset, length] of Object.values(groves.index)) {
    const decoded = gunzipSync(data.subarray(offset, offset + length), { maxOutputLength: 4194304 });
    const rows: MapRow[] = JSON.parse(decoded.toString('utf8', tileBytes * 16));
    for (const row of rows) if (row[3]) places.push(entry(row));
    if (++n % 24 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return places;
}

export function rankPlaces(query: string, entries: Entry[]) {
  const term = normal(query).replace(/ (?:otobus )?duragi$/, '');
  if (term.length < 2 || term.length > 100) return [];
  const matches: Entry[][] = Array.from({ length: 10 }, () => []);
  for (const item of entries) {
    const score =
      item.code === term
        ? 0
        : item.key === term
          ? 1
          : item.key.startsWith(term)
            ? 4
            : item.key.includes(term)
              ? 7
              : -1;
    if (score < 0) continue;
    const bucket = matches[score + (score === 0 ? 0 : item.priority)];
    if (bucket.length < 16) bucket.push(item);
  }
  const seen = new Set<string>();
  const predictions = [];
  for (const {
    row: [x, y, type, name],
    code,
    key,
  } of matches.flat()) {
    const latitude = y / 1e5,
      longitude = x / 1e5;
    const id = code ? 'stop-' + code : key + '-' + Math.round(x / 10) + '-' + Math.round(y / 10);
    if (seen.has(id)) continue;
    seen.add(id);
    const area = type === 'district' ? 'İstanbul' : (detailDistrict(longitude, latitude) ?? 'İstanbul');
    const label = code ? ' · Durak ' + code : type === 'cafes' ? ' · Kafe' : '';
    predictions.push({
      place_id: 'hu-istanbul:' + id,
      description: name + label + ', ' + area,
      coordinate: [latitude, longitude],
    });
    if (predictions.length === 8) break;
  }
  return predictions;
}

const currentEntries = new WeakMap<IettNetwork, { base: Entry[]; places: Entry[] }>();
function withIettStops(base: Entry[]) {
  const network = currentNetwork();
  if (!network) return base;
  const cached = currentEntries.get(network);
  if (cached?.base === base) return cached.places;
  const places = base.filter(item => !item.code || !network.stops.has(item.code));
  for (const [code, s] of network.stops) {
    places.push(entry([Math.round(s.XKOORDINATI * 1e5), Math.round(s.YKOORDINATI * 1e5),
      'bus_stop', s.SDURAKADI, code]));
  }
  currentEntries.set(network, { base, places });
  return places;
}

export async function searchIstanbul(query: string) {
  const root = archiveRoot();
  if (!root || query.trim().length < 2 || query.length > 100) return [];
  if (index?.root !== root) index = { root, value: readPlaces(root) };
  const current = index;
  try {
    return rankPlaces(query, withIettStops(await current.value));
  } catch {
    if (index === current) index = undefined;
    return [];
  }
}
