import { readStopAsset } from './bundled-asset.ts';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import * as zlib from 'node:zlib';
import {
  parseManifest,
  parseSnapshotPointer,
  TRANSIT_SCHEMA_VERSION,
  type TransitConnection,
  type TransitFileMetadata,
  type TransitGeometry,
  type TransitManifest,
  type TransitManifestV1,
  type TransitPattern,
  type TransitRoute,
  type TransitSnapshotPointer,
  type TransitStop,
  type TransitTransfer,
} from './contracts.ts';
import { parseTransitPilot, type TransitPilot, type TransitPilotMode } from './pilot-data.ts';
import { clearStopCountsForTests, getStopGridCell, registerFrozenStopIndex } from './spatial.ts';
import { SnapshotCache } from './snapshot-cache.ts';

const mib = 1024 ** 2;
const maxPointerBytes = 4 * 1024;
const maxManifestBytes = 12 * mib;
const maxCompressedShardBytes = 24 * mib;
const maxUncompressedShardBytes = 64 * mib;
const maxUncompressedConnectionShardBytes = 96 * mib;
const maxJsonDepth = 64;
const maxJsonContainers = 500_000;
// Even a 64 MiB connection bucket with minimum-width fields has fewer than 3M commas.
const maxJsonCommas = 3_000_000;
const maxJsonStringLength = 64 * 1024;
const httpTimeoutMs = 10_000;
const timetableHttpTimeoutMs = 35_000;
const neighborhoodAssetPath = /^versions\/[^/]+\/(?:stops-grid|transfers)\//u;
const timetableAssetPath = /^versions\/[^/]+\/connections\//u;
const contentLinksPath = 'content-links.json.gz';
const routingPilotPath = 'routing-pilot.json';
const routingPilotTimeoutMs = 2_000;
const routingPilotCacheTtlMs = 60_000;
const sha256Pattern = /^[a-f0-9]{64}$/;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const inflateRaw = promisify(zlib.inflateRaw);
const manifestBytesCache = new SnapshotCache<Buffer>(4, 32 * mib);
// Only reuse validated data while the scoped, hash-checked bytes are retained.
// LoadedSnapshot also holds request-specific storage, signals and deadlines.
let parsedManifests = new WeakMap<Buffer, TransitManifest>();
const compressedTimetableCache = new SnapshotCache<Buffer>(8, 64 * mib);
const stopTimetableCache = new SnapshotCache<string>(512, 8 * mib);
const compressedShardCache = new SnapshotCache<Buffer>(8, 4 * mib);
const shardCache = new SnapshotCache<Buffer>(2_048, 64 * mib);
const routingPilotFeedCache = new SnapshotCache<{ expiresAt: number; pending: Promise<RoutingPilotFeed | null> }>(2, 4 * mib);
const preparedRoutingPilotCache = new SnapshotCache<PreparedRoutingPilot>(2, 32 * mib);
const snapshotStorage = Symbol('snapshotStorage');

type PointerName = 'current' | 'previous';
type StartupShardSelector = (manifest: TransitManifest) => readonly string[];

type SnapshotErrorCode = 'DATA_UNAVAILABLE' | 'INVALID_STORAGE_CONFIGURATION' | 'READ_FAILED' | 'SIZE_LIMIT' | 'INVALID_POINTER'
  | 'MANIFEST_HASH' | 'INVALID_MANIFEST' | 'UNDECLARED_SHARD' | 'SHARD_HASH' | 'INVALID_GZIP' | 'INVALID_SHARD'
  | 'JSON_COMPLEXITY' | 'CONNECTION_STREAM_REQUIRED';

const snapshotErrorMessages: Partial<Record<SnapshotErrorCode, string>> = {
  DATA_UNAVAILABLE: 'Transit snapshot data is unavailable',
  INVALID_STORAGE_CONFIGURATION: 'Transit snapshot storage is misconfigured',
};

export class TransitSnapshotError extends Error {
  readonly code: SnapshotErrorCode;
  readonly remoteReadFailure?: string;

  constructor(code: SnapshotErrorCode, remoteReadFailure?: string) {
    super(snapshotErrorMessages[code] ?? `Transit snapshot validation failed (${code})`);
    this.name = 'TransitSnapshotError';
    this.code = code;
    this.remoteReadFailure = remoteReadFailure;
  }
}

interface SnapshotStorage {
  readonly cacheScope: string;
  readonly checkTime?: () => void;
  readonly virtualShards?: ReadonlyMap<string, Buffer>;
  read(path: string, limit: number, immutable: boolean): Promise<Buffer>;
}

interface SnapshotReadOptions {
  checkTime?: () => void;
  signal?: AbortSignal;
}

export type SnapshotConnectionStreamOptions = SnapshotReadOptions;

interface SnapshotPreflightOptions extends SnapshotReadOptions {
  onFallback?: (reason: SnapshotErrorCode) => void;
  connectionPreflight?: 'full' | 'compressed';
  scheduledRouteReads?: boolean;
  parallelPreflight?: boolean;
}

export interface LoadedSnapshot {
  readonly network?: import('../iett-static/network-join.ts').NetworkJoin;
  readonly pointer: Readonly<TransitSnapshotPointer>;
  readonly manifest: TransitManifest;
  readonly version: string;
  readonly usedFallback: boolean;
  readonly routingPilot?: SnapshotRoutingPilot;
  readonly [snapshotStorage]: SnapshotStorage;
}

interface SnapshotRoutingPilot {
  readonly revision: string;
  readonly connections: readonly TransitConnection[];
  readonly schedules: ReadonlyMap<string, readonly (readonly number[])[]>;
  readonly transfers: readonly TransitTransfer[];
}

interface RoutingPilotFeed {
  readonly revision: string;
  readonly data: TransitPilot;
}

interface PreparedRoutingPilot {
  readonly manifest: TransitManifestV1;
  readonly routingPilot: SnapshotRoutingPilot;
  readonly virtualShards: ReadonlyMap<string, Buffer>;
}

interface ShardMetadata extends TransitFileMetadata {
  uncompressedBytes?: number;
  uncompressedSha256?: string;
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function checkJsonComplexity(text: string): void {
  let depth = 0;
  let containers = 0;
  let commas = 0;
  let stringStart = -1;

  // Count containers and member separators. JSON.parse handles syntax.
  for (let offset = 0; offset < text.length; offset++) {
    const character = text[offset];
    if (stringStart !== -1) {
      if (offset - stringStart > maxJsonStringLength) throw new TransitSnapshotError('JSON_COMPLEXITY');
      if (character === '\\') offset++;
      else if (character === '"') stringStart = -1;
      continue;
    }
    switch (character) {
      case '"':
        stringStart = offset + 1;
        break;
      case '[':
      case '{':
        depth++;
        containers++;
        if (depth > maxJsonDepth || containers > maxJsonContainers) throw new TransitSnapshotError('JSON_COMPLEXITY');
        break;
      case ']':
      case '}':
        depth--;
        break;
      case ',':
        commas++;
        if (commas > maxJsonCommas) throw new TransitSnapshotError('JSON_COMPLEXITY');
        break;
    }
  }
}

function parseJson(bytes: Buffer): unknown {
  const text = decoder.decode(bytes);
  checkJsonComplexity(text);
  return JSON.parse(text);
}

function streamCheck(options: SnapshotReadOptions, storage: SnapshotStorage): void {
  storage.checkTime?.();
  options.checkTime?.();
  if (options.signal?.aborted) throw new TransitSnapshotError('READ_FAILED');
}

async function readLocalFile(root: string, path: string, limit: number, checkTime?: () => void): Promise<Buffer> {
  // The local adapter assumes a trusted development/test tree. These checks catch aliases and file swaps.
  const filename = resolve(root, path);
  const fromRoot = relative(root, filename);
  if (fromRoot === '' || fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    throw new TransitSnapshotError('READ_FAILED');
  }
  // Use bigint identities to retain the full inode/file ID on Windows and POSIX.
  checkTime?.();
  const candidate = await lstat(filename, { bigint: true });
  checkTime?.();
  if (!candidate.isFile() || candidate.ino === BigInt(0) || relative(filename, await realpath(filename)) !== '') {
    throw new TransitSnapshotError('READ_FAILED');
  }
  checkTime?.();
  const file = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    checkTime?.();
    const opened = await file.stat({ bigint: true });
    if (!opened.isFile() || opened.dev !== candidate.dev || opened.ino !== candidate.ino || opened.size !== candidate.size) {
      throw new TransitSnapshotError('READ_FAILED');
    }
    if (opened.size > BigInt(limit)) throw new TransitSnapshotError('SIZE_LIMIT');
    const size = Number(opened.size);
    const bytes = Buffer.allocUnsafe(size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      checkTime?.();
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset !== size) throw new TransitSnapshotError('SIZE_LIMIT');
    return bytes.subarray(0, offset);
  } finally {
    await file.close();
  }
}

async function readHttpFile(base: URL, path: string, limit: number, immutable: boolean,
  options: SnapshotReadOptions, timeoutMs = httpTimeoutMs, retry = false): Promise<Buffer> {
  const { checkTime, signal } = options;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    checkTime?.();
    const response = await fetch(new URL(path, base), {
      cache: immutable ? 'default' : 'no-store',
      // Next's Data Cache buffers response clones before validation. Preserve origin/CDN caching for
      // versioned files and let the validated process cache reuse shard data within this instance.
      ...(immutable && { next: { revalidate: 0 } }),
      headers: { 'Accept-Encoding': 'identity', 'Cache-Control': immutable ? 'max-age=31536000' : 'no-cache' },
      redirect: 'error',
      signal: signal ? AbortSignal.any([abort.signal, signal]) : abort.signal,
    });
    if (retry && !signal?.aborted && (response.status === 429 || response.status >= 500)) {
      void response.body?.cancel().catch(() => {});
      return readHttpFile(base, path, limit, immutable, options, timeoutMs);
    }
    const contentEncoding = response.headers.get('content-encoding');
    if (!response.ok) throw new TransitSnapshotError('READ_FAILED', `HTTP_${response.status}`);
    if (!response.body) throw new TransitSnapshotError('READ_FAILED', 'EMPTY_BODY');
    if (contentEncoding !== null && contentEncoding !== 'identity') {
      throw new TransitSnapshotError('READ_FAILED', 'UNEXPECTED_ENCODING');
    }
    const contentLength = response.headers.get('content-length');
    if (contentLength !== null && Number(contentLength) > limit) throw new TransitSnapshotError('SIZE_LIMIT');

    const reader = response.body.getReader();
    let bytes = Buffer.allocUnsafe(Math.min(limit, 64 * 1024));
    let length = 0;
    try {
      for (;;) {
        checkTime?.();
        const { done, value } = await reader.read();
        if (done) return bytes.subarray(0, length);
        const nextLength = length + value.byteLength;
        if (nextLength > limit) throw new TransitSnapshotError('SIZE_LIMIT');
        if (nextLength > bytes.length) {
          const grown = Buffer.allocUnsafe(Math.min(limit, Math.max(nextLength, bytes.length * 2)));
          bytes.copy(grown, 0, 0, length);
          bytes = grown;
        }
        bytes.set(value, length);
        length = nextLength;
      }
    } catch (error) {
      void reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
  } catch (error) {
    if (retry && !signal?.aborted && (abort.signal.aborted || error instanceof TypeError)) {
      return readHttpFile(base, path, limit, immutable, options, timeoutMs);
    }
    if (!signal?.aborted && abort.signal.aborted) throw new TransitSnapshotError('READ_FAILED', 'ASSET_TIMEOUT');
    if (!signal?.aborted && error instanceof TypeError) throw new TransitSnapshotError('READ_FAILED', 'FETCH_FAILED');
    throw error;
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

// This module uses Node-only filesystem, crypto, and zlib imports and is a server entry point.
async function getStorage(options: SnapshotPreflightOptions = {}): Promise<SnapshotStorage> {
  const { checkTime } = options;
  checkTime?.();
  const local = process.env.TRANSIT_DATA_STORAGE_PATH?.trim();
  if (local && process.env.NODE_ENV === 'production') {
    throw new TransitSnapshotError('INVALID_STORAGE_CONFIGURATION');
  }
  try {
    if (local) {
      const root = await realpath(resolve(local));
      return {
        cacheScope: `file:${root}`,
        checkTime,
        read: (path, limit) => readLocalFile(root, path, limit, path === routingPilotPath ? undefined : checkTime),
      };
    }
    const base = new URL(process.env.TRANSIT_DATA_BASE_URL ?? '');
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
      throw new TransitSnapshotError('DATA_UNAVAILABLE');
    }
    if (!base.pathname.endsWith('/')) base.pathname += '/';
    return {
      cacheScope: base.href,
      checkTime,
      read: (path, limit, immutable) => {
        if (path === routingPilotPath) {
          // A lookup before the optional file is uploaded can leave a cached WordPress 404 at its bare URL.
          const cachePeriod = Math.floor(Date.now() / routingPilotCacheTtlMs);
          return readHttpFile(base, `${path}?period=${cachePeriod}`, limit, false, {}, routingPilotTimeoutMs);
        }
        const scheduled = immutable && options.scheduledRouteReads === true;
        const timetable = scheduled && timetableAssetPath.test(path);
        return readHttpFile(base, path, limit, immutable, options, timetable ? timetableHttpTimeoutMs : httpTimeoutMs,
          timetable || (scheduled && neighborhoodAssetPath.test(path)));
      },
    };
  } catch {
    throw new TransitSnapshotError('DATA_UNAVAILABLE');
  }
}

async function readAsset(storage: SnapshotStorage, path: string, limit: number, immutable: boolean): Promise<Buffer> {
  storage.checkTime?.();
  const bytes = await storage.read(path, limit, immutable).catch((error: unknown) => {
    storage.checkTime?.();
    if (error instanceof TransitSnapshotError) throw error;
    throw new TransitSnapshotError('READ_FAILED');
  });
  storage.checkTime?.();
  return bytes;
}

async function readPointer(storage: SnapshotStorage, name: PointerName): Promise<TransitSnapshotPointer> {
  if (name !== 'current' && name !== 'previous') throw new TransitSnapshotError('INVALID_POINTER');
  const bytes = await readAsset(storage, `${name}.json`, maxPointerBytes, false);
  try {
    return parseSnapshotPointer(parseJson(bytes));
  } catch (error) {
    if (error instanceof TransitSnapshotError) throw error;
    throw new TransitSnapshotError('INVALID_POINTER');
  }
}

export async function loadSnapshotPointer(name: PointerName): Promise<TransitSnapshotPointer> {
  return readPointer(await getStorage(), name);
}

function maxExpandedShardBytes(path: string): number {
  return path.startsWith('connections/') ? maxUncompressedConnectionShardBytes : maxUncompressedShardBytes;
}

function hasValidShardMetadata(path: string, file: ShardMetadata): boolean {
  if (file.bytes > maxCompressedShardBytes) return false;
  const { uncompressedBytes, uncompressedSha256 } = file;
  // Schema 1 producer manifests publish the compressed digest and size. When expanded
  // integrity metadata is supplied, require the complete pair and apply the same hard cap.
  if (!Object.hasOwn(file, 'uncompressedBytes') && !Object.hasOwn(file, 'uncompressedSha256')) return true;
  return typeof uncompressedBytes === 'number' && Number.isSafeInteger(uncompressedBytes)
    && uncompressedBytes > 0 && uncompressedBytes <= maxExpandedShardBytes(path)
    && typeof uncompressedSha256 === 'string' && sha256Pattern.test(uncompressedSha256);
}

function freezeManifest(manifest: TransitManifest): TransitManifest {
  const pending: object[] = [manifest];
  while (pending.length > 0) {
    const value = pending.pop()!;
    Object.freeze(value);
    for (const child of Object.values(value)) {
      if (child !== null && typeof child === 'object') pending.push(child);
    }
  }
  return manifest;
}

async function readManifest(storage: SnapshotStorage, pointer: TransitSnapshotPointer): Promise<TransitManifest> {
  const cacheKey = JSON.stringify([storage.cacheScope, pointer.version, pointer.manifestSha256]);
  let bytes = manifestBytesCache.get(cacheKey);
  if (!bytes) {
    bytes = await readStopAsset(pointer.manifestSha256, maxManifestBytes,
      () => readAsset(storage, `versions/${pointer.version}/manifest.json`, maxManifestBytes, true));
    if (sha256(bytes) !== pointer.manifestSha256) throw new TransitSnapshotError('MANIFEST_HASH');
  }
  const cached = parsedManifests.get(bytes);
  if (cached) return cached;
  let manifest: TransitManifest;
  try {
    manifest = parseManifest(parseJson(bytes));
  } catch (error) {
    if (error instanceof TransitSnapshotError) throw error;
    throw new TransitSnapshotError('INVALID_MANIFEST');
  }
  if (manifest.version !== pointer.version
    || !Object.entries(manifest.files).every(([path, file]) => hasValidShardMetadata(path, file))) {
    throw new TransitSnapshotError('INVALID_MANIFEST');
  }
  const frozen = freezeManifest(manifest);
  registerFrozenStopIndex(frozen);
  parsedManifests.set(bytes, frozen);
  manifestBytesCache.set(cacheKey, bytes, bytes.byteLength + 2 * cacheKey.length + 128);
  return frozen;
}

export async function loadManifest(pointer: TransitSnapshotPointer): Promise<TransitManifest> {
  let validated: TransitSnapshotPointer;
  try {
    validated = parseSnapshotPointer(pointer);
  } catch {
    throw new TransitSnapshotError('INVALID_POINTER');
  }
  return readManifest(await getStorage(), validated);
}

function gzipCrc(bytes: Buffer): number {
  return updateGzipCrc(0, bytes);
}

let fallbackCrcTable: Uint32Array | undefined;

function updateGzipCrc(value: number, bytes: Buffer): number {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(bytes, value);
  // Node 20 lacks zlib.crc32. Use the same IEEE CRC-32 polynomial for the gzip footer.
  fallbackCrcTable ??= new Uint32Array(256);
  if (fallbackCrcTable[1] === 0) for (let index = 0; index < fallbackCrcTable.length; index++) {
    let entry = index;
    for (let bit = 0; bit < 8; bit++) entry = (entry >>> 1) ^ ((entry & 1) ? 0xedb88320 : 0);
    fallbackCrcTable[index] = entry;
  }
  let crc = value ^ 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ fallbackCrcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

async function expandShard(compressed: Buffer, metadata: ShardMetadata, legacyLimit: number): Promise<Buffer> {
  // The PHP producer emits a fixed-size gzip header without optional fields and exactly one member.
  if (compressed.length < 20 || compressed.readUInt32BE() !== 0x1f8b0800) {
    throw new TransitSnapshotError('INVALID_GZIP');
  }
  const footer = compressed.length - 8;
  const deflateBytes = compressed.subarray(10, footer);
  const maxOutputLength = metadata.uncompressedBytes ?? legacyLimit;
  let expanded: Buffer;
  let consumed: number;
  try {
    // zlib returns the engine with info=true, but Node's inflateRaw declaration omits that overload.
    const result = await inflateRaw(deflateBytes, { info: true, maxOutputLength }) as unknown as {
      buffer: Buffer;
      engine: { bytesWritten: number };
    };
    expanded = result.buffer;
    consumed = result.engine.bytesWritten;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE') {
      throw new TransitSnapshotError('SIZE_LIMIT');
    }
    throw new TransitSnapshotError('INVALID_GZIP');
  }
  if (consumed !== deflateBytes.length || expanded.length !== compressed.readUInt32LE(footer + 4)
    || gzipCrc(expanded) !== compressed.readUInt32LE(footer)) {
    throw new TransitSnapshotError('INVALID_GZIP');
  }
  if (metadata.uncompressedBytes !== undefined && expanded.length !== metadata.uncompressedBytes) {
    throw new TransitSnapshotError('SIZE_LIMIT');
  }
  if (metadata.uncompressedSha256 !== undefined && sha256(expanded) !== metadata.uncompressedSha256) {
    throw new TransitSnapshotError('SHARD_HASH');
  }
  return expanded;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function shardKey(snapshot: LoadedSnapshot, relativePath: string): string {
  const storage = snapshot[snapshotStorage];
  if (storage.virtualShards?.has(relativePath)) {
    return JSON.stringify([storage.cacheScope, snapshot.version, snapshot.pointer.manifestSha256,
      relativePath, snapshot.routingPilot?.revision]);
  }
  return JSON.stringify([storage.cacheScope, snapshot.version, snapshot.pointer.manifestSha256, relativePath]);
}

/** An immutable hour stores relative GTFS seconds. Keep storage URLs out of shared keys. */
export function stopHourKey(snapshot: LoadedSnapshot, path: string) {
  return sha256(Buffer.from(shardKey(snapshot, path)));
}

/** Isolate a public stop's immutable schedule by storage, verified manifest, shard and service day. */
export function stopTimetableBucket(snapshot: LoadedSnapshot, path: string, serviceDate: string, stopId: string) {
  const key = JSON.stringify([shardKey(snapshot, path), serviceDate, stopId]);
  return {
    read(): TransitConnection[] | undefined {
      const rows = stopTimetableCache.get(key);
      return rows === undefined ? undefined : JSON.parse(rows) as TransitConnection[];
    },
    store(rows: string[]) {
      const value = '[' + rows.join(',') + ']';
      stopTimetableCache.set(key, value, 2 * (value.length + key.length) + 128);
    },
  };
}

function shardMetadata(snapshot: LoadedSnapshot, relativePath: string, connectionsOnly = false): ShardMetadata {
  if (!relativePath.endsWith('.json.gz') || !Object.hasOwn(snapshot.manifest.files, relativePath)
    || (connectionsOnly && !relativePath.startsWith('connections/'))) {
    throw new TransitSnapshotError('UNDECLARED_SHARD');
  }
  return snapshot.manifest.files[relativePath];
}

async function readCompressedShard(snapshot: LoadedSnapshot, relativePath: string,
  options: SnapshotReadOptions = {}): Promise<Buffer> {
  const storage = snapshot[snapshotStorage];
  streamCheck(options, storage);
  const metadata = shardMetadata(snapshot, relativePath);
  const key = shardKey(snapshot, relativePath);
  // Small neighborhood reads must not evict the timetable just checked by preflight.
  const cache = relativePath.startsWith('connections/') ? compressedTimetableCache : compressedShardCache;
  let compressed = cache.get(key);
  if (!compressed) {
    const load = () => readAsset(storage, `versions/${snapshot.version}/${relativePath}`, metadata.bytes, true);
    compressed = storage.virtualShards?.get(relativePath)
      ?? (relativePath === contentLinksPath ? await readStopAsset(metadata.sha256, metadata.bytes, load) : await load());
    if (compressed.length !== metadata.bytes) throw new TransitSnapshotError('SIZE_LIMIT');
    if (sha256(compressed) !== metadata.sha256) throw new TransitSnapshotError('SHARD_HASH');
    cache.set(key, compressed, compressed.byteLength + 2 * key.length + 128);
  }
  streamCheck(options, storage);
  return compressed;
}

async function* expandGzipChunks(compressed: Buffer, metadata: ShardMetadata, limit: number,
  options: SnapshotReadOptions, storage: SnapshotStorage): AsyncGenerator<Buffer> {
  if (compressed.length < 20 || compressed.readUInt32BE() !== 0x1f8b0800) {
    throw new TransitSnapshotError('INVALID_GZIP');
  }
  const footer = compressed.length - 8;
  const deflateBytes = compressed.subarray(10, footer);
  const inflater = zlib.createInflateRaw({ chunkSize: 64 * 1024 });
  let expandedBytes = 0;
  let crc = 0;
  const expandedHash = metadata.uncompressedSha256 === undefined ? undefined : createHash('sha256');
  let consumed = 0;
  try {
    inflater.end(deflateBytes);
    for await (const value of inflater) {
      streamCheck(options, storage);
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
      expandedBytes += chunk.length;
      if (expandedBytes > (metadata.uncompressedBytes ?? limit)) throw new TransitSnapshotError('SIZE_LIMIT');
      crc = updateGzipCrc(crc, chunk);
      expandedHash?.update(chunk);
      yield chunk;
    }
    consumed = inflater.bytesWritten;
  } catch (error) {
    if (error instanceof TransitSnapshotError) throw error;
    if (options.signal?.aborted) throw new TransitSnapshotError('READ_FAILED');
    throw new TransitSnapshotError('INVALID_GZIP');
  } finally {
    inflater.destroy();
  }
  streamCheck(options, storage);
  if (consumed !== deflateBytes.length || expandedBytes !== compressed.readUInt32LE(footer + 4)
    || crc !== compressed.readUInt32LE(footer)) throw new TransitSnapshotError('INVALID_GZIP');
  if (metadata.uncompressedBytes !== undefined && expandedBytes !== metadata.uncompressedBytes) {
    throw new TransitSnapshotError('SIZE_LIMIT');
  }
  if (metadata.uncompressedSha256 !== undefined && expandedHash?.digest('hex') !== metadata.uncompressedSha256) {
    throw new TransitSnapshotError('SHARD_HASH');
  }
}

function createComplexityTracker() {
  let depth = 0;
  let containers = 0;
  let commas = 0;
  let inString = false;
  let escaped = false;
  let stringLength = 0;
  return {
    pushFlatObject(text: string) {
      containers++;
      if (containers > maxJsonContainers || depth + 1 > maxJsonDepth) throw new TransitSnapshotError('JSON_COMPLEXITY');
      // The fast path excludes commas in strings, including escaped punctuation.
      for (let i = text.indexOf(','); i >= 0; i = text.indexOf(',', i + 1)) commas++;
      if (commas > maxJsonCommas) throw new TransitSnapshotError('JSON_COMPLEXITY');
    },
    pushStringRun(length: number) {
      stringLength += length;
      if (stringLength > maxJsonStringLength) throw new TransitSnapshotError('JSON_COMPLEXITY');
    },
    push(character: string) {
      if (inString) {
        stringLength++;
        if (stringLength > maxJsonStringLength) throw new TransitSnapshotError('JSON_COMPLEXITY');
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        return;
      }
      if (character === '"') {
        inString = true;
        stringLength = 0;
      } else if (character === '[' || character === '{') {
        depth++;
        containers++;
        if (depth > maxJsonDepth || containers > maxJsonContainers) throw new TransitSnapshotError('JSON_COMPLEXITY');
      } else if (character === ']' || character === '}') {
        depth--;
      } else if (character === ',') {
        commas++;
        if (commas > maxJsonCommas) throw new TransitSnapshotError('JSON_COMPLEXITY');
      }
    },
    finish() {
      if (inString || escaped || depth !== 0) throw new TransitSnapshotError('INVALID_SHARD');
    },
  };
}

async function* parseConnectionChunks(chunks: AsyncIterable<Buffer>, compact = false): AsyncGenerator<unknown> {
  const streamDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const prefix = '{"connections":[';
  let prefixAt = 0;
  let phase: 'prefix' | 'value' | 'separator' | 'suffix' | 'done' = 'prefix';
  let record = '';
  let recordDepth = 0;
  let recordInString = false;
  let recordEscaped = false;
  const complexity = createComplexityTracker();
  // Only plain, complete objects within this chunk. The alternatives have disjoint
  // first characters. Nested values, escapes, quoted commas and split records
  // continue through the streaming parser with the same cumulative limits.
  const flat = /\{(?:"[^"\\,]*"|[^"\\[\]{}])*\}/y;
  const stringBoundary = /["\\]/gu;

  function* accept(text: string): Generator<unknown> {
    for (let offset = 0; offset < text.length; offset++) {
      // Most of a timetable shard is quoted IDs. Only quotes and escapes can change
      // the parser's state, so append literal string runs as slices.
      if (recordInString && !recordEscaped) {
        stringBoundary.lastIndex = offset;
        const next = stringBoundary.exec(text)?.index ?? text.length;
        if (next > offset) {
          complexity.pushStringRun(next - offset);
          record += text.slice(offset, next);
          offset = next;
        }
        if (offset === text.length) break;
      }
      const character = text[offset];
      if (compact && phase === 'value' && recordDepth === 0 && character === '{') {
        flat.lastIndex = offset;
        const raw = flat.exec(text)?.[0];
        if (raw && raw.length < maxJsonStringLength) {
          complexity.pushFlatObject(raw);
          const parsed: unknown = JSON.parse(raw);
          if (!isRecord(parsed)) throw new TransitSnapshotError('INVALID_SHARD');
          phase = 'separator';
          offset += raw.length - 1;
          yield parsed;
          continue;
        }
      }
      complexity.push(character);
      if (phase === 'prefix') {
        if (character !== prefix[prefixAt++]) throw new TransitSnapshotError('INVALID_SHARD');
        if (prefixAt === prefix.length) phase = 'value';
        continue;
      }
      if (recordDepth > 0) {
        record += character;
        if (recordInString) {
          if (recordEscaped) recordEscaped = false;
          else if (character === '\\') recordEscaped = true;
          else if (character === '"') recordInString = false;
        } else if (character === '"') recordInString = true;
        else if (character === '{' || character === '[') recordDepth++;
        else if (character === '}' || character === ']') recordDepth--;
        if (recordDepth === 0) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(record);
          } catch {
            throw new TransitSnapshotError('INVALID_SHARD');
          }
          if (!isRecord(parsed)) throw new TransitSnapshotError('INVALID_SHARD');
          record = '';
          phase = 'separator';
          yield parsed;
        }
        continue;
      }
      if (/\s/u.test(character)) continue;
      if (phase === 'value') {
        if (character === ']') phase = 'suffix';
        else if (character === '{') {
          record = '{';
          recordDepth = 1;
        } else throw new TransitSnapshotError('INVALID_SHARD');
      } else if (phase === 'separator') {
        if (character === ',') phase = 'value';
        else if (character === ']') phase = 'suffix';
        else throw new TransitSnapshotError('INVALID_SHARD');
      } else if (phase === 'suffix') {
        if (character !== '}') throw new TransitSnapshotError('INVALID_SHARD');
        phase = 'done';
      } else {
        throw new TransitSnapshotError('INVALID_SHARD');
      }
    }
  }

  // One await per small batch instead of several promises per connection in
  // the forward scan. Never retain the expanded timetable in memory.
  function* decode(text: string) {
    if (!compact) return yield* accept(text);
    let batch: unknown[] = [];
    for (const record of accept(text)) {
      batch.push(record);
      if (batch.length === 128) {
        yield batch;
        batch = [];
      }
    }
    if (batch.length) yield batch;
  }

  try {
    for await (const chunk of chunks) yield* decode(streamDecoder.decode(chunk, { stream: true }));
    yield* decode(streamDecoder.decode());
  } catch (error) {
    if (error instanceof TransitSnapshotError) throw error;
    throw new TransitSnapshotError('INVALID_SHARD');
  }
  complexity.finish();
  // The nested generator advances this state; widen here because TypeScript does not
  // propagate closure assignments back into its outer-flow narrowing.
  if ((phase as string) !== 'done' || recordDepth !== 0) throw new TransitSnapshotError('INVALID_SHARD');
}

/** Stream validated records individually or in bounded blocks for the forward scan. */
export function streamSnapshotConnections(snapshot: LoadedSnapshot, relativePath: string,
  options: SnapshotConnectionStreamOptions & { batches: true }): AsyncGenerator<unknown[]>;
export function streamSnapshotConnections(snapshot: LoadedSnapshot, relativePath: string,
  options?: SnapshotConnectionStreamOptions): AsyncGenerator<unknown>;
export async function* streamSnapshotConnections(snapshot: LoadedSnapshot, relativePath: string,
  options: SnapshotConnectionStreamOptions & { batches?: boolean } = {}): AsyncGenerator<unknown> {
  const storage = snapshot[snapshotStorage];
  const metadata = shardMetadata(snapshot, relativePath, true);
  const compressed = await readCompressedShard(snapshot, relativePath, options);
  const chunks = expandGzipChunks(compressed, metadata, maxExpandedShardBytes(relativePath), options, storage);
  yield* parseConnectionChunks(chunks, options.batches);
}

export async function loadSnapshotShard<T>(snapshot: LoadedSnapshot, relativePath: string): Promise<T> {
  if (relativePath.startsWith('connections/')) throw new TransitSnapshotError('CONNECTION_STREAM_REQUIRED');
  const storage = snapshot[snapshotStorage];
  storage.checkTime?.();
  // The captured manifest's own inventory keys have already passed the relative-path validator.
  const metadata = shardMetadata(snapshot, relativePath);
  const key = shardKey(snapshot, relativePath);
  const cached = shardCache.get(key);
  if (cached) return JSON.parse(decoder.decode(cached)) as T;

  const compressed = await readCompressedShard(snapshot, relativePath);
  const expanded = await expandShard(compressed, metadata, maxExpandedShardBytes(relativePath));
  storage.checkTime?.();
  let value: unknown;
  try {
    value = parseJson(expanded);
  } catch (error) {
    if (error instanceof TransitSnapshotError) throw error;
    throw new TransitSnapshotError('INVALID_SHARD');
  }
  if (!isRecord(value) || (relativePath === contentLinksPath
    && (value.schemaVersion !== TRANSIT_SCHEMA_VERSION || !isRecord(value.links)))) {
    throw new TransitSnapshotError('INVALID_SHARD');
  }
  // Cache private JSON buffers. Parsing again gives each caller its own mutable result.
  shardCache.set(key, expanded, expanded.buffer.byteLength + 2 * key.length + 128);
  return value as T;
}

/** Load and fully validate the compact, directional transfer graph declared by schema v2. */
export async function loadSnapshotTransferGraph(snapshot: LoadedSnapshot): Promise<readonly TransitTransfer[]> {
  if (snapshot.manifest.schemaVersion === 1) return snapshot.routingPilot?.transfers ?? [];
  const value = await loadSnapshotShard<unknown>(snapshot, snapshot.manifest.indexes.transferGraph);
  if (!isRecord(value) || !Array.isArray(value.transfers)) throw new TransitSnapshotError('INVALID_SHARD');
  const transfers: TransitTransfer[] = [];
  const seen = new Set<string>();
  for (const entry of value.transfers) {
    if (!isRecord(entry) || typeof entry.fromStopId !== 'string' || typeof entry.toStopId !== 'string'
      || entry.fromStopId === entry.toStopId || !Object.hasOwn(snapshot.manifest.indexes.stops, entry.fromStopId)
      || !Object.hasOwn(snapshot.manifest.indexes.stops, entry.toStopId)
      || !Number.isSafeInteger(entry.distanceMeters) || (entry.distanceMeters as number) < 0
      || (entry.distanceMeters as number) > 350 || !Number.isSafeInteger(entry.seconds)
      || (entry.seconds as number) < Math.ceil((entry.distanceMeters as number) / 1.1) + 60
      || (entry.seconds as number) > 3600 || !isRecord(entry.evidence)
      || !['source', 'cms', 'manual'].includes(entry.evidence.type as string)
      || typeof entry.evidence.reference !== 'string' || entry.evidence.reference.trim() === ''
      || Buffer.byteLength(entry.evidence.reference) > 512) throw new TransitSnapshotError('INVALID_SHARD');
    const key = `${entry.fromStopId}\0${entry.toStopId}`;
    if (seen.has(key)) throw new TransitSnapshotError('INVALID_SHARD');
    seen.add(key);
    transfers.push(entry as unknown as TransitTransfer);
  }
  return transfers;
}

const pilotDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul', calendar: 'gregory', numberingSystem: 'latn',
  year: 'numeric', month: '2-digit', day: '2-digit',
});

function pilotServiceDate(value: Date): string {
  const parts = Object.fromEntries(pilotDateFormat.formatToParts(value).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function readRoutingPilot(storage: SnapshotStorage): Promise<RoutingPilotFeed | null> {
  const { cacheScope } = storage;
  const now = Date.now();
  const cached = routingPilotFeedCache.get(cacheScope);
  if (cached && cached.expiresAt > now) return cached.pending;
  const pending = storage.read(routingPilotPath, mib, false)
    .then((bytes) => ({ revision: sha256(bytes), data: parseTransitPilot(parseJson(bytes)) }))
    .catch(() => null);
  routingPilotFeedCache.set(cacheScope, { expiresAt: now + routingPilotCacheTtlMs, pending }, mib);
  // Don't keep a network miss for a full successful-cache interval.
  void pending.then((result) => {
    if (!result && routingPilotFeedCache.get(cacheScope)?.pending === pending) {
      routingPilotFeedCache.set(cacheScope, { expiresAt: Date.now() + 2_000, pending }, mib);
    }
  });
  return pending;
}

function pilotCoversDate(feed: RoutingPilotFeed, departureAt: Date): boolean {
  return Number.isFinite(departureAt.getTime())
    && pilotServiceDate(departureAt) <= feed.data.validThrough
    && pilotServiceDate(new Date()) <= feed.data.validThrough;
}

export async function getAvailableTransitPilotModes(departureAt: Date): Promise<readonly TransitPilotMode[]> {
  const storage = await getStorage().catch(() => null);
  const feed = storage ? await readRoutingPilot(storage) : null;
  if (!feed || !pilotCoversDate(feed, departureAt)) return [];
  return [...new Set(feed.data.routes.map(({ mode }) => mode))];
}

export async function metroRoutingStations(date: Date) {
  const storage = await getStorage().catch(() => null);
  const feed = storage && await readRoutingPilot(storage);
  if (!feed || !pilotCoversDate(feed, date)) return null;
  const lines = feed.data.routes.filter(({ mode }) => mode === 'metro');
  // Only suggest stations represented in the same schedule the router uses.
  return lines.flatMap(({ lineCode, directions }) => {
    const stops = directions.flatMap(({ stops }) => stops);
    return [...new Map(stops.map(({ id, name, latitude, longitude }) =>
      [id, { id, lineCode, name, latitude, longitude }])).values()];
  });
}

function pilotDigest(id: string): string {
  return sha256(Buffer.from(id));
}

async function prepareRoutingPilot(snapshot: LoadedSnapshot, base: TransitManifestV1,
  feed: RoutingPilotFeed): Promise<PreparedRoutingPilot> {
  const { data, revision } = feed;
  const files = { ...base.files };
  const indexes = {
    ...base.indexes,
    stops: { ...base.indexes.stops }, stopGrid: { ...base.indexes.stopGrid },
    routes: { ...base.indexes.routes }, patterns: { ...base.indexes.patterns },
    shapes: { ...base.indexes.shapes }, sourceShapes: { ...base.indexes.sourceShapes },
    transfers: { ...base.indexes.transfers },
    calendarRules: { ...base.indexes.calendarRules }, serviceClasses: { ...base.indexes.serviceClasses },
  };
  const virtualShards = new Map<string, Buffer>();
  const stopsByCell = new Map<string, Map<string, TransitStop>>();
  const connections: TransitConnection[] = [];
  const schedules = new Map<string, readonly (readonly number[])[]>();
  const endDate = data.validThrough < base.serviceDateRange.end ? data.validThrough : base.serviceDateRange.end;

  function addShard(path: string, payload: object, replace = false) {
    if (!replace && Object.hasOwn(files, path)) throw new TransitSnapshotError('INVALID_SHARD');
    const expanded = Buffer.from(JSON.stringify(payload));
    const compressed = zlib.gzipSync(expanded);
    const metadata: ShardMetadata = {
      bytes: compressed.length, sha256: sha256(compressed),
      uncompressedBytes: expanded.length, uncompressedSha256: sha256(expanded),
    };
    if (!hasValidShardMetadata(path, metadata)) throw new TransitSnapshotError('SIZE_LIMIT');
    files[path] = metadata;
    virtualShards.set(path, compressed);
  }

  for (const route of data.routes) {
    const routeId = `pilot:${route.mode}:${route.id}`;
    if (Object.hasOwn(indexes.routes, routeId)) throw new TransitSnapshotError('INVALID_SHARD');
    const routeRecord: TransitRoute = {
      routeId, shortName: route.lineCode, longName: route.name,
      routeType: route.mode === 'metro' ? 1 : 1501, patternIds: [],
    };
    for (const [direction, data] of route.directions.entries()) {
      const directionId = direction === 0 ? '0' : '1';
      const variantId = `${routeId}:${directionId}`;
      const patternId = pilotDigest(`${variantId}:pattern`);
      const shapeId = pilotDigest(`${variantId}:shape`);
      const tripId = `${variantId}:trip`;
      const serviceId = `${variantId}:service`;
      const serviceClass = pilotDigest(serviceId);
      if (Object.hasOwn(indexes.calendarRules, serviceId) || Object.hasOwn(indexes.serviceClasses, serviceClass)) {
        throw new TransitSnapshotError('INVALID_SHARD');
      }
      indexes.calendarRules[serviceId] = serviceClass;
      indexes.serviceClasses[serviceClass] = {
        serviceIds: [serviceId],
        calendar: {
          startDate: base.serviceDateRange.start, endDate,
          weekdays: data.departures.map((day) => day.length ? 1 : 0) as TransitManifestV1['indexes']['serviceClasses'][string]['calendar']['weekdays'],
          addedDates: [], removedDates: [],
        },
      };
      const stopIds: string[] = [];
      for (const [index, stop] of data.stops.entries()) {
        const { id: stopId, name, latitude, longitude } = stop;
        if (Object.hasOwn(base.indexes.stops, stopId)) throw new TransitSnapshotError('INVALID_SHARD');
        const cell = getStopGridCell([latitude, longitude]);
        if (!cell) throw new TransitSnapshotError('INVALID_SHARD');
        const cellStops = stopsByCell.get(cell) ?? new Map<string, TransitStop>();
        cellStops.set(stopId, { stopId, name, latitude, longitude, stopCode: null });
        stopsByCell.set(cell, cellStops);
        stopIds.push(stopId);
        const next = data.stops[index + 1];
        if (!next) continue;
        connections.push({
          routeId, tripId, serviceId, serviceClass, directionId, patternId, shapeId,
          headsign: data.stops.at(-1)!.name, fromStopId: stopId, toStopId: next.id,
          departure: stop.elapsedSeconds, arrival: next.elapsedSeconds,
          stopSequence: index + 1, arrivalStopSequence: index + 2,
          pickupType: 0, dropOffType: 0, mode: route.mode, durationSecondsEstimated: true,
        });
      }

      const sourceShapeId = data.geometry ? `${variantId}:shape-source` : null;
      const shape: TransitGeometry = {
        shapeId, sourceShapeId, geometryQuality: sourceShapeId ? 'exact' : 'approximate',
        points: data.geometry ?? data.stops.map(({ latitude, longitude }) => [latitude, longitude]),
      };
      const pattern: TransitPattern = { patternId, routeId, directionId, stopIds, shapeIds: [shapeId], tripIds: [tripId] };
      const patternPath = `patterns/${patternId}.json.gz`;
      const shapePath = `shapes/${shapeId}.json.gz`;
      addShard(patternPath, { patterns: [pattern] });
      addShard(shapePath, { shapes: [shape] });
      indexes.patterns[patternId] = patternPath;
      indexes.shapes[shapeId] = shapePath;
      if (sourceShapeId) {
        if (Object.hasOwn(indexes.sourceShapes, sourceShapeId)) throw new TransitSnapshotError('INVALID_SHARD');
        indexes.sourceShapes[sourceShapeId] = shapeId;
      }
      routeRecord.patternIds.push(patternId);
      schedules.set(patternId, data.departures);
    }
    const routePath = `routes/${pilotDigest(routeId)}.json.gz`;
    addShard(routePath, routeRecord);
    indexes.routes[routeId] = routePath;
  }

  await Promise.all([...stopsByCell].map(async ([cell, records]) => {
    const digest = pilotDigest(cell);
    const stopPath = `stops-grid/${digest}.json.gz`;
    const existing = Object.hasOwn(base.indexes.stopGrid, cell);
    const original = existing ? await loadSnapshotShard<unknown>(snapshot, stopPath) : undefined;
    if (existing && (!isRecord(original) || original.cell !== cell || original.precision !== 0.01
      || !Array.isArray(original.stops))) throw new TransitSnapshotError('INVALID_SHARD');
    const baseStops = isRecord(original) && Array.isArray(original.stops) ? original.stops : [];
    addShard(stopPath, { cell, precision: 0.01, stops: [...baseStops, ...records.values()] }, existing);
    indexes.stopGrid[cell] = stopPath;
    for (const id of records.keys()) indexes.stops[id] = stopPath;
    if (!existing) {
      const transferPath = `transfers/${digest}.json.gz`;
      addShard(transferPath, { cell, transfers: [] });
      indexes.transfers[cell] = transferPath;
    }
  }));

  const transfers = data.transfers.filter(({ fromStopId, toStopId }) =>
    Object.hasOwn(indexes.stops, fromStopId) && Object.hasOwn(indexes.stops, toStopId));
  return {
    manifest: freezeManifest({ ...base, files, indexes }) as TransitManifestV1,
    routingPilot: Object.freeze({ revision, connections, schedules, transfers }),
    virtualShards,
  };
}

/** Attach the optional pilot after the base snapshot is pinned. Bad pilot data leaves it intact. */
export async function loadSnapshotWithRoutingPilot(snapshot: LoadedSnapshot, departureAt: Date): Promise<LoadedSnapshot> {
  const base = snapshot.manifest;
  if (base.schemaVersion !== 1 || snapshot.routingPilot) return snapshot;
  const storage = snapshot[snapshotStorage];
  try {
    const feed = await readRoutingPilot(storage);
    if (!feed || !pilotCoversDate(feed, departureAt) || feed.data.validThrough < base.serviceDateRange.start) return snapshot;
    const key = JSON.stringify([storage.cacheScope, snapshot.pointer.manifestSha256, feed.revision]);
    let prepared = preparedRoutingPilotCache.get(key);
    if (!prepared) {
      prepared = await prepareRoutingPilot(snapshot, base, feed);
      const bytes = Buffer.byteLength(JSON.stringify(prepared.manifest))
        + [...prepared.virtualShards.values()].reduce((sum, compressed) => sum + compressed.length, 0);
      preparedRoutingPilotCache.set(key, prepared, bytes);
    }
    return Object.freeze({
      ...snapshot, manifest: prepared.manifest, routingPilot: prepared.routingPilot,
      [snapshotStorage]: { ...storage, virtualShards: prepared.virtualShards },
    });
  } catch {
    return snapshot;
  }
}

async function readSnapshot(storage: SnapshotStorage, name: PointerName): Promise<LoadedSnapshot> {
  const pointer = Object.freeze(await readPointer(storage, name));
  const manifest = await readManifest(storage, pointer);
  return Object.freeze({
    pointer, manifest, version: pointer.version, usedFallback: name === 'previous', [snapshotStorage]: storage,
  });
}

function snapshotFailure(error: unknown): TransitSnapshotError {
  if (error instanceof TransitSnapshotError) return error;
  throw error;
}

async function attemptSnapshot(storage: SnapshotStorage, name: PointerName, selectShards: StartupShardSelector,
  options: SnapshotPreflightOptions) {
  if (options.parallelPreflight) options.signal?.throwIfAborted();
  const snapshot = await readSnapshot(storage, name).catch(snapshotFailure);
  if (snapshot instanceof TransitSnapshotError) return snapshot;

  // The selector runs outside the storage error handling, even when it throws a snapshot error.
  const paths = new Set([contentLinksPath, ...selectShards(snapshot.manifest)]);
  const preflight = async (path: string) => {
    if (!path.startsWith('connections/')) {
      await loadSnapshotShard(snapshot, path);
    } else if (options.connectionPreflight === 'compressed') {
      await readCompressedShard(snapshot, path, { checkTime: storage.checkTime });
    } else {
      for await (const _record of streamSnapshotConnections(snapshot, path, { checkTime: storage.checkTime })) {
        // Full preflight validates the complete startup shard without retaining its records.
        void _record;
      }
    }
  };
  if (!options.parallelPreflight) {
    try {
      for (const path of paths) await preflight(path);
      return snapshot;
    } catch (error) {
      return snapshotFailure(error);
    }
  }

  // Stop assigning paths on the first failure. Drain in-flight reads before trying another version.
  const pending = paths.values();
  let failed = false;
  const worker = async () => {
    try {
      while (!failed) {
        options.checkTime?.();
        options.signal?.throwIfAborted();
        const next = pending.next();
        if (next.done) break;
        await preflight(next.value);
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  };
  const results = await Promise.allSettled(Array.from({ length: Math.min(4, paths.size) }, worker));
  options.checkTime?.();
  options.signal?.throwIfAborted();
  let failure: TransitSnapshotError | undefined;
  for (const result of results) {
    if (result.status === 'rejected') failure = snapshotFailure(result.reason);
  }
  return failure ?? snapshot;
}

/** Pin a snapshot after validating the shard paths needed to start this request. */
export async function loadActiveSnapshotWithPreflight(selectShards: StartupShardSelector,
  options: SnapshotPreflightOptions = {}): Promise<LoadedSnapshot> {
  const storage = await getStorage(options);
  const current = await attemptSnapshot(storage, 'current', selectShards, options);
  if (!(current instanceof TransitSnapshotError)) return current;

  const fallback = await attemptSnapshot(storage, 'previous', selectShards, options);
  if (fallback instanceof TransitSnapshotError) throw new TransitSnapshotError('DATA_UNAVAILABLE');
  if (options.onFallback) options.onFallback(current.code);
  else console.warn({ event: 'transit_snapshot_fallback', version: fallback.version, reason: current.code });
  return fallback;
}

export async function loadActiveSnapshot(): Promise<LoadedSnapshot> {
  return loadActiveSnapshotWithPreflight(() => []);
}

export function clearTransitSnapshotCacheForTests(): void {
  manifestBytesCache.clear();
  parsedManifests = new WeakMap();
  clearStopCountsForTests();
  stopTimetableCache.clear();
  shardCache.clear();
  compressedShardCache.clear();
  compressedTimetableCache.clear();
  routingPilotFeedCache.clear();
  preparedRoutingPilotCache.clear();
}
