import { readStopAsset } from '../transit/bundled-asset.ts';
import { networkDirectory, networkLine, networkStop, type IettNetwork } from './network.ts';
import { currentNetwork } from './network-service.ts';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import * as zlib from 'node:zlib';
import { SnapshotCache } from '../transit/snapshot-cache.ts';
import {
  normalizeIettStaticCode,
  parseIettStaticDirectory,
  parseIettStaticLine,
  parseIettStaticManifest,
  parseIettStaticPointer,
  parseIettStaticStop,
  type IettStaticDirectory,
  type IettStaticFileMetadata,
  type IettStaticLine,
  type IettStaticManifest,
  type IettStaticPointer,
  type IettStaticStop,
} from './contracts.ts';

const mib = 1024 ** 2;
const maxPointerBytes = 4 * 1024;
const maxManifestBytes = 16 * mib;
const maxCompressedShardBytes = 16 * mib;
const maxExpandedShardBytes = 64 * mib;
const maxJsonDepth = 64;
const maxJsonContainers = 250_000;
const maxJsonCommas = 2_000_000;
const maxJsonStringLength = 64 * 1024;
const httpTimeoutMs = 10_000;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const inflateRaw = promisify(zlib.inflateRaw);
const manifestCache = new SnapshotCache<Buffer>(4, 8 * mib);
const compressedCache = new SnapshotCache<Buffer>(32, 64 * mib);
const expandedCache = new SnapshotCache<Buffer>(16, 64 * mib);
const storageSymbol = Symbol('iettStaticStorage');

type PointerName = 'current' | 'previous';
type ErrorCode = 'DATA_UNAVAILABLE' | 'INVALID_STORAGE_CONFIGURATION' | 'READ_FAILED' | 'SIZE_LIMIT'
  | 'INVALID_POINTER' | 'MANIFEST_HASH' | 'INVALID_MANIFEST' | 'UNDECLARED_SHARD' | 'SHARD_HASH'
  | 'INVALID_GZIP' | 'INVALID_SHARD' | 'JSON_COMPLEXITY';

const errorMessages: Partial<Record<ErrorCode, string>> = {
  DATA_UNAVAILABLE: 'İETT static data is unavailable',
  INVALID_STORAGE_CONFIGURATION: 'İETT static storage is misconfigured',
};

export class IettStaticSourceError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode) {
    super(errorMessages[code] ?? `İETT static validation failed (${code})`);
    this.name = 'IettStaticSourceError';
    this.code = code;
  }
}

interface StaticStorage {
  readonly cacheScope: string;
  read(path: string, limit: number, immutable: boolean): Promise<Buffer>;
}

export interface LoadedIettStaticPackage {
  readonly network?: IettNetwork;
  readonly pointer: Readonly<IettStaticPointer>;
  readonly manifest: IettStaticManifest;
  readonly version: string;
  readonly usedFallback: boolean;
  readonly [storageSymbol]: StaticStorage;
}

export interface LoadedIettStaticResource<T> {
  readonly data: T;
  readonly networkCheckedAt?: string;
  readonly version: string;
  readonly generatedAt: string;
  readonly usedFallback: boolean;
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function checkJsonComplexity(text: string): void {
  let depth = 0;
  let containers = 0;
  let commas = 0;
  let stringStart = -1;
  for (let offset = 0; offset < text.length; offset++) {
    const character = text[offset];
    if (stringStart !== -1) {
      if (offset - stringStart > maxJsonStringLength) throw new IettStaticSourceError('JSON_COMPLEXITY');
      if (character === '\\') offset++;
      else if (character === '"') stringStart = -1;
      continue;
    }
    if (character === '"') stringStart = offset + 1;
    else if (character === '[' || character === '{') {
      depth++;
      containers++;
      if (depth > maxJsonDepth || containers > maxJsonContainers) {
        throw new IettStaticSourceError('JSON_COMPLEXITY');
      }
    } else if (character === ']' || character === '}') depth--;
    else if (character === ',' && ++commas > maxJsonCommas) throw new IettStaticSourceError('JSON_COMPLEXITY');
  }
}

function parseJson(bytes: Buffer): unknown {
  const text = decoder.decode(bytes);
  checkJsonComplexity(text);
  return JSON.parse(text);
}

async function readLocalFile(root: string, path: string, limit: number): Promise<Buffer> {
  const filename = resolve(root, path);
  const fromRoot = relative(root, filename);
  if (fromRoot === '' || fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    throw new IettStaticSourceError('READ_FAILED');
  }
  const candidate = await lstat(filename, { bigint: true });
  if (!candidate.isFile() || candidate.ino === BigInt(0) || relative(filename, await realpath(filename)) !== '') {
    throw new IettStaticSourceError('READ_FAILED');
  }
  const file = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = await file.stat({ bigint: true });
    if (!opened.isFile() || opened.dev !== candidate.dev || opened.ino !== candidate.ino || opened.size !== candidate.size) {
      throw new IettStaticSourceError('READ_FAILED');
    }
    if (opened.size > BigInt(limit)) throw new IettStaticSourceError('SIZE_LIMIT');
    const expected = Number(opened.size);
    const bytes = Buffer.allocUnsafe(expected + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset !== expected) throw new IettStaticSourceError('SIZE_LIMIT');
    return bytes.subarray(0, offset);
  } finally {
    await file.close();
  }
}

async function readHttpFile(base: URL, path: string, limit: number, immutable: boolean): Promise<Buffer> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), httpTimeoutMs);
  try {
    const response = await fetch(new URL(path, base), {
      cache: immutable ? 'default' : 'no-store',
      ...(immutable && { next: { revalidate: 0 } }),
      headers: {
        'Accept-Encoding': 'identity',
        'Cache-Control': immutable ? 'max-age=31536000' : 'no-cache',
      },
      redirect: 'error',
      signal: abort.signal,
    });
    const encoding = response.headers.get('content-encoding');
    if (!response.ok || !response.body || (encoding !== null && encoding !== 'identity')) {
      throw new IettStaticSourceError('READ_FAILED');
    }
    const contentLength = response.headers.get('content-length');
    if (contentLength !== null && Number(contentLength) > limit) throw new IettStaticSourceError('SIZE_LIMIT');
    const reader = response.body.getReader();
    let bytes = Buffer.allocUnsafe(Math.min(limit, 64 * 1024));
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return bytes.subarray(0, length);
        const nextLength = length + value.byteLength;
        if (nextLength > limit) throw new IettStaticSourceError('SIZE_LIMIT');
        if (nextLength > bytes.length) {
          const grown = Buffer.allocUnsafe(Math.min(limit, Math.max(nextLength, bytes.length * 2)));
          bytes.copy(grown, 0, 0, length);
          bytes = grown;
        }
        bytes.set(value, length);
        length = nextLength;
      }
    } finally {
      reader.releaseLock();
    }
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

async function getStorage(): Promise<StaticStorage> {
  const local = process.env.IETT_STATIC_STORAGE_PATH?.trim();
  if (local && process.env.NODE_ENV === 'production') {
    throw new IettStaticSourceError('INVALID_STORAGE_CONFIGURATION');
  }
  try {
    if (local) {
      const root = await realpath(resolve(local));
      return { cacheScope: `file:${root}`, read: (path, limit) => readLocalFile(root, path, limit) };
    }
    const base = new URL(process.env.IETT_STATIC_BASE_URL ?? '');
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
      throw new IettStaticSourceError('DATA_UNAVAILABLE');
    }
    if (!base.pathname.endsWith('/')) base.pathname += '/';
    return { cacheScope: base.href, read: (path, limit, immutable) => readHttpFile(base, path, limit, immutable) };
  } catch (error) {
    if (error instanceof IettStaticSourceError) throw error;
    throw new IettStaticSourceError('DATA_UNAVAILABLE');
  }
}

async function readAsset(storage: StaticStorage, path: string, limit: number, immutable: boolean): Promise<Buffer> {
  try {
    return await storage.read(path, limit, immutable);
  } catch (error) {
    if (error instanceof IettStaticSourceError) throw error;
    throw new IettStaticSourceError('READ_FAILED');
  }
}

async function readPointer(storage: StaticStorage, name: PointerName): Promise<IettStaticPointer> {
  try {
    return parseIettStaticPointer(parseJson(await readAsset(storage, `${name}.json`, maxPointerBytes, false)));
  } catch (error) {
    if (error instanceof IettStaticSourceError) throw error;
    throw new IettStaticSourceError('INVALID_POINTER');
  }
}

function freezeDeep<T>(root: T): T {
  const pending: object[] = [];
  if (root !== null && typeof root === 'object') pending.push(root);
  while (pending.length > 0) {
    const value = pending.pop()!;
    Object.freeze(value);
    for (const child of Object.values(value)) {
      if (child !== null && typeof child === 'object' && !Object.isFrozen(child)) pending.push(child);
    }
  }
  return root;
}

// Only coalesce immutable, validated objects. The mutable current/previous pointers
// are still read on every package lookup, and failed reads are never retained.
function shareLatest<T>() {
  let entry: { key: string; pending: Promise<T> } | undefined;
  return {
    read(key: string, load: () => Promise<T>) {
      if (entry?.key === key) return entry.pending;
      const pending = load();
      entry = { key, pending };
      pending.catch(() => { if (entry?.pending === pending) entry = undefined; });
      return pending;
    },
    clear() { entry = undefined; },
  };
}

const verifiedManifest = shareLatest<IettStaticManifest>();
const verifiedDirectory = shareLatest<IettStaticDirectory>();

async function readManifest(storage: StaticStorage, pointer: IettStaticPointer): Promise<IettStaticManifest> {
  const cacheKey = JSON.stringify([storage.cacheScope, pointer.version, pointer.manifestSha256]);
  return verifiedManifest.read(cacheKey, () => readVerifiedManifest(storage, pointer, cacheKey));
}

async function readVerifiedManifest(storage: StaticStorage, pointer: IettStaticPointer, cacheKey: string) {
  let bytes = manifestCache.get(cacheKey);
  if (!bytes) {
    bytes = await readStopAsset(pointer.manifestSha256, maxManifestBytes,
      () => readAsset(storage, `versions/${pointer.version}/manifest.json`, maxManifestBytes, true));
    if (sha256(bytes) !== pointer.manifestSha256) throw new IettStaticSourceError('MANIFEST_HASH');
    manifestCache.set(cacheKey, bytes, bytes.length + cacheKey.length * 2 + 128);
  }
  try {
    const manifest = parseIettStaticManifest(parseJson(bytes));
    if (manifest.version !== pointer.version
      || Object.values(manifest.files).some((file) => file.bytes > maxCompressedShardBytes)) {
      throw new IettStaticSourceError('INVALID_MANIFEST');
    }
    return freezeDeep(manifest);
  } catch (error) {
    if (error instanceof IettStaticSourceError) throw error;
    throw new IettStaticSourceError('INVALID_MANIFEST');
  }
}

function updateCrc(value: number, bytes: Buffer): number {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(bytes, value);
  let crc = value ^ 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function expandGzip(compressed: Buffer): Promise<Buffer> {
  if (compressed.length < 20 || compressed.readUInt32BE() !== 0x1f8b0800) {
    throw new IettStaticSourceError('INVALID_GZIP');
  }
  const footer = compressed.length - 8;
  const deflated = compressed.subarray(10, footer);
  try {
    const result = await inflateRaw(deflated, {
      info: true,
      maxOutputLength: maxExpandedShardBytes,
    }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
    const expanded = result.buffer;
    if (result.engine.bytesWritten !== deflated.length
      || expanded.length !== compressed.readUInt32LE(footer + 4)
      || updateCrc(0, expanded) !== compressed.readUInt32LE(footer)) {
      throw new IettStaticSourceError('INVALID_GZIP');
    }
    return expanded;
  } catch (error) {
    if (error instanceof IettStaticSourceError) throw error;
    if (error instanceof Error && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE') {
      throw new IettStaticSourceError('SIZE_LIMIT');
    }
    throw new IettStaticSourceError('INVALID_GZIP');
  }
}

function shardKey(snapshot: LoadedIettStaticPackage, path: string): string {
  return JSON.stringify([
    snapshot[storageSymbol].cacheScope,
    snapshot.version,
    snapshot.pointer.manifestSha256,
    path,
  ]);
}

async function readShard(snapshot: LoadedIettStaticPackage, path: string): Promise<Buffer> {
  const metadata: IettStaticFileMetadata | undefined = snapshot.manifest.files[path];
  if (!path.endsWith('.json.gz') || metadata === undefined) throw new IettStaticSourceError('UNDECLARED_SHARD');
  const key = shardKey(snapshot, path);
  let expanded = expandedCache.get(key);
  if (expanded) return expanded;
  let compressed = compressedCache.get(key);
  if (!compressed) {
    const directory = path === snapshot.manifest.indexes.directory;
    const load = () => readAsset(snapshot[storageSymbol], `versions/${snapshot.version}/${path}`, metadata.bytes, true);
    compressed = directory ? await readStopAsset(metadata.sha256, metadata.bytes, load) : await load();
    if (compressed.length !== metadata.bytes) throw new IettStaticSourceError('SIZE_LIMIT');
    if (sha256(compressed) !== metadata.sha256) throw new IettStaticSourceError('SHARD_HASH');
    compressedCache.set(key, compressed, compressed.length + key.length * 2 + 128);
  }
  expanded = await expandGzip(compressed);
  expandedCache.set(key, expanded, expanded.length + key.length * 2 + 128);
  return expanded;
}

function parseShard<T>(bytes: Buffer, parser: (value: unknown) => T): T {
  try {
    return freezeDeep(parser(parseJson(bytes)));
  } catch (error) {
    if (error instanceof IettStaticSourceError) throw error;
    throw new IettStaticSourceError('INVALID_SHARD');
  }
}

async function readPackage(storage: StaticStorage, name: PointerName): Promise<LoadedIettStaticPackage> {
  const pointer = Object.freeze(await readPointer(storage, name));
  const manifest = await readManifest(storage, pointer);
  return Object.freeze({
    pointer,
    manifest,
    version: pointer.version,
    usedFallback: name === 'previous',
    network: manifest.schemaVersion === 3 && name === 'current' ? currentNetwork() : undefined,
    [storageSymbol]: storage,
  });
}

async function readDirectory(snapshot: LoadedIettStaticPackage): Promise<IettStaticDirectory> {
  const path = snapshot.manifest.indexes.directory;
  const directory = await verifiedDirectory.read(shardKey(snapshot, path), async () =>
    parseShard(await readShard(snapshot, path), parseIettStaticDirectory));
  return snapshot.network ? networkDirectory(snapshot.network, directory) : directory;
}

async function attempt<T>(storage: StaticStorage, name: PointerName,
  operation: (snapshot: LoadedIettStaticPackage) => Promise<T>,
  load = readPackage): Promise<T | IettStaticSourceError> {
  try {
    return await operation(await load(storage, name));
  } catch (error) {
    if (error instanceof IettStaticSourceError) return error;
    throw error;
  }
}

async function withFallback<T>(operation: (snapshot: LoadedIettStaticPackage) => Promise<T>,
  loadCurrent = readPackage): Promise<T> {
  const storage = await getStorage();
  const current = await attempt(storage, 'current', operation, loadCurrent);
  if (!(current instanceof IettStaticSourceError)) return current;
  const previous = await attempt(storage, 'previous', operation);
  if (previous instanceof IettStaticSourceError) throw new IettStaticSourceError('DATA_UNAVAILABLE');
  console.warn({ event: 'iett_static_fallback', version: 'previous', reason: current.code });
  return previous;
}

function resource<T>(snapshot: LoadedIettStaticPackage, data: T, networkCheckedAt?: string): LoadedIettStaticResource<T> {
  return Object.freeze({
    data,
    ...(networkCheckedAt && { networkCheckedAt }),
    version: snapshot.version,
    generatedAt: snapshot.manifest.generatedAt,
    usedFallback: snapshot.usedFallback,
  });
}

async function withDirectory(snapshot: LoadedIettStaticPackage) {
  return Object.freeze({ ...snapshot, directory: await readDirectory(snapshot) });
}

export async function loadActiveIettStaticPackage(): Promise<LoadedIettStaticPackage & { directory: IettStaticDirectory }> {
  return withFallback(withDirectory);
}

export async function loadIettStaticDirectory(): Promise<LoadedIettStaticResource<IettStaticDirectory>> {
  return withFallback(async (snapshot) => resource(snapshot, await readDirectory(snapshot)));
}

// A stop may share several lines. Resolve their shards against one validated manifest.
export async function readIettLineFromPackage(snapshot: LoadedIettStaticPackage, code: string): Promise<IettStaticLine | null> {
  const normalized = normalizeIettStaticCode(code);
  if (normalized === null) return null;
  const path = snapshot.manifest.indexes.lines[normalized];
  if (path === undefined) return snapshot.network ? networkLine(snapshot.network, normalized, null) : null;
  const data = parseShard(await readShard(snapshot, path), parseIettStaticLine);
  if (data.line.SHATKODU !== normalized) throw new IettStaticSourceError('INVALID_SHARD');
  return snapshot.network ? networkLine(snapshot.network, normalized, data) : data;
}

export async function loadIettStaticLine(code: string): Promise<LoadedIettStaticResource<IettStaticLine> | null> {
  if (normalizeIettStaticCode(code) === null) return null;
  return withFallback(async (snapshot) => {
    await readDirectory(snapshot);
    const data = await readIettLineFromPackage(snapshot, code);
    if (!data) return null;
    const network = snapshot.network;
    const checkedAt = network?.lines.has(data.line.SHATKODU) ? network.checkedAt : undefined;
    return resource(snapshot, data, checkedAt);
  });
}

async function loadStop(code: string, loadCurrent = readPackage): Promise<LoadedIettStaticResource<IettStaticStop> | null> {
  if (!/^[0-9]{1,12}$/.test(code)) return null;
  return withFallback(async (snapshot) => {
    const path = snapshot.manifest.indexes.stops[code];
    if (path === undefined) {
      // A missing code is authoritative only for a healthy directory.
      await readDirectory(snapshot);
      const added = snapshot.network && networkStop(snapshot.network, code, null);
      return added ? resource(snapshot, added, snapshot.network?.checkedAt) : null;
    }
    // Both files are pinned by the verified manifest. Require both to succeed
    // before exposing the stop, without waiting a second network round trip.
    const [, bytes] = await Promise.all([readDirectory(snapshot), readShard(snapshot, path)]);
    const data = parseShard(bytes, parseIettStaticStop);
    if (data.stop.SDPICARETNO !== code) throw new IettStaticSourceError('INVALID_SHARD');
    const network = snapshot.network;
    return resource(snapshot, network ? networkStop(network, code, data)! : data,
      network?.stops.has(code) ? network.checkedAt : undefined);
  }, loadCurrent);
}

export async function loadIettStaticStop(code: string) {
  return loadStop(code);
}

// Public stop HTML already caches individual stops for 15 minutes. For a burst of
// different stops, share one current manifest per worker for at most one minute.
// API, live and directory callers outside these pages still check every pointer.
export function createStopPageSource() {
  let active: { scope: string; until: number; pending: Promise<LoadedIettStaticPackage>; network?: IettNetwork } | undefined;

  function current(storage: StaticStorage) {
    const network = currentNetwork();
    if (active?.scope === storage.cacheScope && network === active.network && Date.now() < active.until) return active.pending;
    const pending = readPackage(storage, 'current');
    active = { scope: storage.cacheScope, until: Date.now() + 60_000, pending, network };
    pending.catch(() => { if (active?.pending === pending) active = undefined; });
    return pending;
  }

  async function checked<T>(load: () => Promise<T>) {
    try {
      return await load();
    } catch (error) {
      active = undefined;
      throw error;
    }
  }

  return {
    loadPackage: () => checked(async () => {
      const snapshot = await withFallback(withDirectory, current);
      if (snapshot.usedFallback) active = undefined;
      return snapshot;
    }),
    loadStop: (code: string) => checked(async () => {
      const result = await loadStop(code, async (storage) => {
        const previous = active;
        const pending = current(storage);
        const snapshot = await pending;
        // Never derive a new 404 from a cached index. Check for newly published stops.
        if (pending === previous?.pending && !Object.hasOwn(snapshot.manifest.indexes.stops, code)) {
          if (active === previous) active = undefined;
          return current(storage);
        }
        return snapshot;
      });
      if (!result || result.usedFallback) active = undefined;
      return result;
    }),
  };
}

export function clearIettStaticCacheForTests(): void {
  verifiedManifest.clear();
  verifiedDirectory.clear();
  manifestCache.clear();
  compressedCache.clear();
  expandedCache.clear();
}
