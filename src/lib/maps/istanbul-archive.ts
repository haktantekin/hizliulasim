import { open, stat, readFile, type FileHandle } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolveLineLink, routeFileCode } from './iett-link.ts';
import { currentNetwork } from '../iett-static/network-service.ts';
import { mapBoard, mapPlans } from './iett-network.ts';
import { join } from 'node:path';
import groves from '../../app/harita/ortakoy/groves.json' with { type: 'json' };
import { loadRoad } from '../../../scripts/harita/iett-roads.mjs';

const { iettVersion } = groves;
const names = new Set(['istanbul-base.pmtiles', 'istanbul-buildings.pmtiles', 'istanbul-details.bin']);
export function archiveRoot() {
  const override = process.env.HU_ISTANBUL_MAP_DIR?.trim();
  if (override) return override;
  // The VDS switches the map data and the matching page index atomically.
  const bundled = join(process.cwd(), 'data', 'istanbul-map');
  if (process.env.NODE_ENV === 'development' && !existsSync(bundled)) {
    return join(process.cwd(), '.tmp', 'istanbul-test', 'mobile-opt');
  }
  return bundled;
}
export async function readIettLineLink(query: URLSearchParams) {
  const root = archiveRoot();
  const code = routeFileCode(query.get('hat')?.toUpperCase() ?? '');
  if (!root || !code) return;
  try {
    const network = currentNetwork();
    const plans = network && mapPlans(network, code);
    if (plans) return resolveLineLink(query, plans);
    const file = join(root, 'iett', iettVersion, 'routes', code + '.json');
    return resolveLineLink(query, JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return undefined;
  }
}

export async function hasIstanbulArchive() {
  const root = archiveRoot();
  if (!root) return false;
  try {
    const files = await Promise.all(
      [...names, 'iett/' + iettVersion + '/routes'].map((name) => stat(join(root, name))),
    );
    return (
      files.at(-1)?.isDirectory() === true && files.slice(0, -1).every((f) => f.isFile() && f.size > 0)
    );
  } catch {
    return false;
  }
}

const error = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'private, max-age=3600, no-transform',
};
async function readSlice(fd: FileHandle, start: number, length: number) {
  const data = new Uint8Array(length);
  let n = 0;
  while (n < length) {
    const { bytesRead } = await fd.read(data, n, length - n, start + n);
    if (!bytesRead) throw Error('Incomplete archive');
    n += bytesRead;
  }
  return data;
}

// Public page keys only. File name, offset and length are server-controlled.
async function detailPage(root: string, key: string) {
  const pages: Record<string, number[]> = groves.index;
  if (!Object.hasOwn(pages, key)) return error(404);
  const [start, length] = pages[key];
  const fd = await open(join(root, 'istanbul-details.bin'), 'r');
  try {
    return new Response(await readSlice(fd, start, length), {
      headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(length) },
    });
  } finally {
    await fd.close();
  }
}

async function bytes(file: string, range: string | null) {
  const fd = await open(file, 'r');
  try {
    const { size } = await fd.stat();
    const match = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
    const start = Number(match?.[1]),
      end = Math.min(Number(match?.[2]), size - 1);
    if (
      !match ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      end < start ||
      end - start >= 2097152
    )
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    const data = await readSlice(fd, start, end - start + 1);
    return new Response(data, {
      status: 206,
      headers: {
        ...headers,
        'Content-Type': 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
        'Content-Length': String(data.length),
      },
    });
  } finally {
    await fd.close();
  }
}

// Only request road geometry for an actual locally indexed line. Coalesce requests
// for one direction. Neither the stop selected nor user coordinates leave the app.
const cache = new Map<string, { expires: number; data: unknown }>();
const pending = new Map<string, Promise<unknown>>();
async function road(dir: string, id: string) {
  const saved = cache.get(id);
  if (saved && saved.expires > Date.now()) return saved.data;
  const task = pending.get(id);
  if (task) return task;
  if (pending.size >= 8) throw Error('busy');
  const request = (async () => {
    const file = join(dir, 'roads', id + '.json');
    try {
      if (Date.now() - (await stat(file)).mtimeMs < 86400000)
        return JSON.parse(await readFile(file, 'utf8'));
    } catch {
      /* no local shape */
    }
    const data = await loadRoad(id);
    if (cache.size >= 96) cache.delete(cache.keys().next().value!);
    cache.set(id, { data, expires: Date.now() + (data ? 3600000 : 180000) });
    return data;
  })().finally(() => pending.delete(id));
  pending.set(id, request);
  return request;
}
export async function mapResource(parts: string[], range: string | null) {
  const root = archiveRoot();
  if (!root) return error(404);
  try {
    if (parts.length === 1 && names.has(parts[0])) return await bytes(join(root, parts[0]), range);
    if (parts.length === 2 && parts[0] === 'istanbul-details') return await detailPage(root, parts[1]);
    if (parts[0] !== 'iett' || parts[1] !== iettVersion) return error(404);
    const dir = join(root, 'iett', iettVersion);
    const name = parts.at(-1)!;
    const network = currentNetwork();
    if (parts.length === 4 && parts[2] === 'roads') {
      const match = /^([A-Z0-9-]{1,16})_[GD]_D0\.json$/.exec(name);
      if (!match) return error(404);
      const code = match[1] === '19V-1' ? '19V' : match[1];
      if (!network?.lines.has(code) && !(await stat(join(dir, 'routes', code + '.json'))).isFile()) return error(404);
      const data = await road(dir, name.slice(0, -5));
      return Response.json(data, {
        headers: { ...headers, 'Cache-Control': data ? 'private, max-age=900' : 'private, max-age=180' },
      });
    }
    const plan = parts.length === 4 && parts[2] === 'routes' && /^[A-Z0-9-]{1,16}\.json$/.test(name);
    if (!plan && !(parts.length === 3 && /^\d{1,10}\.json$/.test(name))) return error(404);
    if (network) {
      const key = name.slice(0, -5);
      const dynamic = { ...headers, 'Cache-Control': 'private, max-age=180' };
      if (plan) {
        const plans = mapPlans(network, key);
        if (plans) return Response.json(plans, { headers: dynamic });
      } else {
        const original = await readFile(join(dir, name), 'utf8').catch(e => {
          if (e.code !== 'ENOENT') throw e;
          return '{}';
        });
        const board = mapBoard(network, key, JSON.parse(original));
        return Object.keys(board).length ? Response.json(board, { headers: dynamic }) : error(404);
      }
    }
    return new Response(await readFile(join(dir, plan ? 'routes' : '', name), 'utf8'), {
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  } catch (e) {
    return error((e as NodeJS.ErrnoException)?.code === 'ENOENT' ? 404 : 503);
  }
}
