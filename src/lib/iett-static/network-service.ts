import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import { getDurakDetay, getHat } from '../../services/iett.ts';
import { loadManifest, loadSnapshotPointer } from '../transit/snapshot-source.ts';
import type { TransitManifest } from '../transit/contracts.ts';
import { collectNetwork, checkCoverage, indexNetwork, type NetworkData, type IettNetwork } from './network.ts';
import { joinNetwork, readNetworkIds, type NetworkIds, type NetworkJoin } from './network-join.ts';

type Publication = { data: NetworkData; keys?: NetworkIds };
type State = {
  publication?: Publication;
  network?: IettNetwork;
  joined?: NetworkJoin;
  revision?: string;
  attempted?: number;
  failure?: 'lines' | 'stops' | 'validation' | 'storage';
  pending?: Promise<void>;
  timer?: NodeJS.Timeout;
};

const shared = globalThis as typeof globalThis & { huIettNetworkV1?: State };
const state = shared.huIettNetworkV1 ??= {} as State;
const hour = 3600000;
const directory = join('.next', 'cache', 'hu-iett');
const file = join(directory, 'network-v1.json.gz');

export function currentNetwork() {
  return state.network;
}

export function networkRevision() {
  return state.revision ?? 'base';
}

export function currentNetworkJoin(manifest: TransitManifest) {
  const keys = state.publication?.keys;
  const resources = manifest.schemaVersion === 1 && manifest.source.resources;
  if (!keys || !resources || !state.network || resources.routes?.sha256 !== keys.routesSha
    || resources.stops?.sha256 !== keys.stopsSha) return;
  return state.joined ??= joinNetwork(state.network, keys, manifest);
}

export function networkStatus() {
  const { network, publication } = state;
  return { checkedAt: network?.checkedAt ?? null, updating: Boolean(state.pending), lines: network?.lines.size ?? 0,
    stops: network?.stops.size ?? 0, directions: publication?.data.lines.reduce((n,l) => n + l.paths.length, 0) ?? 0,
    mapping: Boolean(publication?.keys), failure: state.failure ?? null };
}

function publish(publication: Publication) {
  checkCoverage(publication.data, state.publication?.data);
  const network = indexNetwork(publication.data);
  const { lines, stops } = publication.data;
  state.revision = createHash('sha256').update(JSON.stringify([lines, stops])).digest('hex');
  state.publication = publication;
  state.network = network;
  state.joined = undefined;
}

async function refresh() {
  if (!state.network) {
    try {
      const raw = await promisify(gunzip)(await readFile(file), { maxOutputLength: 10_000_000 });
      publish(JSON.parse(raw.toString('utf8')));
    } catch { /* New or damaged release cache: retain the verified CMS data while downloading. */ }
  }
  const previous = state.publication;
  const stale = !previous || Date.now() - Date.parse(previous.data.checkedAt) >= 6 * hour;
  const mapping = loadSnapshotPointer('current').then(loadManifest)
    .then(manifest => readNetworkIds(manifest, previous?.keys))
    .catch(() => previous?.keys);
  const fail = (stage: 'lines' | 'stops') => (error: unknown): never => {
    if (state.pending) state.failure ??= stage;
    throw error;
  };
  const data = stale
    ? await Promise.all([getHat('', 25000).catch(fail('lines')), getDurakDetay('', 90000).catch(fail('stops'))]).then(([lines, rows]) =>
      collectNetwork(lines, rows, new Date().toISOString()))
    : previous.data;
  const keys = await mapping;
  if (data === previous?.data && keys === previous.keys) return;
  // Compact strings copied from SOAP must not keep the entire XML buffer alive.
  const json = JSON.stringify({ data, keys });
  publish(JSON.parse(json));
  try {
    await mkdir(directory, { recursive: true });
    const temporary = file + '.' + process.pid + '.tmp';
    await writeFile(temporary, await promisify(gzip)(json), { mode: 0o600 });
    await rename(temporary, file);
  } catch (error) {
    state.failure = 'storage';
    throw error;
  }
}

// One writer for the long-running VDS Node process. No scheduler or SOAP calls
// on public page reads. A failed attempt leaves the last complete revision in use.
export function refreshIettNetwork() {
  if (state.pending) return state.pending;
  const now = Date.now();
  if (state.attempted && now - state.attempted < 15 * 60_000) return Promise.resolve();
  state.attempted = now;
  state.failure = undefined;
  state.pending = refresh().catch(() => {
    state.failure ??= 'validation';
    console.warn({ event: 'iett_network_refresh_failed', stage: state.failure, usingNetwork: Boolean(state.network) });
  }).finally(() => { state.pending = undefined; });
  return state.pending;
}

export function startIettNetwork() {
  if (state.timer) return;
  void refreshIettNetwork();
  state.timer = setInterval(() => { void refreshIettNetwork(); }, 30 * 60_000);
  state.timer.unref();
}
