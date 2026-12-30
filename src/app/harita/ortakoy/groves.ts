import { side, sample, treeLimit, treePage, tileBytes, tileCount, treeSlot } from './tree-grid.ts';
import groveData from './groves.json' with { type: 'json' };
import type { Point } from './engine-types';

export type MapRow = [number, number, string, string, string?];
const pageIndex: Record<string, number[]> = groveData.index;
const scale = tileCount * 1024;
function project(lng: number, lat: number): Point {
  return [
    (lng / 360 + 0.5) * scale,
    ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * scale) / 2,
  ];
}

// MapLibre unprojects the four edges of the pitched screen into a convex
// footprint. Keep a small ground margin for crowns and shadows at the edges.
function footprint(corners: Point[], metres: number) {
  const points = corners.map(([x, y]) => project(x, y));
  const edges = points.map(([x, y], i) => {
    const [u, v] = points[(i + 1) % 4];
    const length = Math.hypot(u - x, v - y);
    const a = (y - v) / length,
      b = (u - x) / length;
    return { a, b, c: a * x + b * y - 18 / metres };
  });
  const xx = points.map((p) => p[0]),
    yy = points.map((p) => p[1]);
  const west = Math.min(...xx) - 18 / metres,
    east = Math.max(...xx) + 18 / metres;
  const north = Math.min(...yy) - 18 / metres,
    south = Math.max(...yy) + 18 / metres;
  return (x: number, y: number, size = 0) => {
    if (x + size < west || x > east || y + size < north || y > south) return false;
    for (const { a, b, c } of edges) {
      if (a * (a > 0 ? x + size : x) + b * (b > 0 ? y + size : y) < c) return false;
    }
    return true;
  };
}

// A CDN can drop Range on a .bin cache miss. Request one indexed page
// as a complete resource so the browser never needs the whole archive.
async function fetchPage(key: number, signal?: AbortSignal) {
  const response = await fetch('/harita-data/istanbul-details/' + key, { signal });
  if (response.status !== 200) {
    await response.body?.cancel();
    throw Error('Map detail page unavailable');
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function unpackGrove(packed: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Only intersecting pages stay decoded. A bounded compressed cache lets the
// user pan back without another download. No abandoned fetch can replace the
// set of pages in the current camera view.
type PageLoader = (offset: number, length: number, signal?: AbortSignal) => Promise<Uint8Array<ArrayBuffer>>;
export function treeStore(load?: PageLoader, capacity = 64, unpack = unpackGrove) {
  const cache = new Map<number, Uint8Array<ArrayBuffer>>();
  // Navigation draws trees but not directory pins. Keep the packed rows
  // until a caller actually asks for visible places.
  type Page = { mask: Uint8Array; rows: Uint8Array; points?: MapRow[] };
  let active = new Map<number, Page>();
  async function page(key: number, signal?: AbortSignal): Promise<Page> {
    const previous = active.get(key);
    if (previous) return previous;
    const [offset, length] = pageIndex[key];
    const packed = cache.get(key) ?? (await (load ? load(offset, length, signal) : fetchPage(key, signal)));
    signal?.throwIfAborted();
    if (packed.byteLength !== length) throw Error('Incomplete tree page');
    const bytes = await unpack(packed);
    signal?.throwIfAborted();
    if (bytes.length <= tileBytes * 16) throw Error('Incomplete tree page');
    const rows = bytes.subarray(tileBytes * 16);
    cache.delete(key);
    cache.set(key, packed);
    if (cache.size > capacity) cache.delete(cache.keys().next().value!);
    return { mask: bytes.subarray(0, tileBytes * 16), rows };
  }
  async function localTrees(
    [lng, lat]: Point,
    mobile: boolean,
    signal?: AbortSignal,
    corners?: Point[],
    drawTrees = true,
  ) {
    const [u, v] = project(lng, lat);
    const metres = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / scale;
    const intersects = corners && footprint(corners, metres);
    const radius = mobile ? 680 : 1020;
    const reach = radius / metres;
    const keys = new Set<number>();
    const tiles = [];
    for (let x = Math.floor((u - reach) / 1024); x <= (u + reach) / 1024; x++) {
      for (let y = Math.floor((v - reach) / 1024); y <= (v + reach) / 1024; y++) {
        const key = treePage(x, y);
        if (!pageIndex[key] || (intersects && !intersects(x * 1024, y * 1024, 1024))) continue;
        keys.add(key);
        tiles.push({ x, y, key });
      }
    }
    const pages = new Map(await Promise.all([...keys].map(async (k) => [k, await page(k, signal)] as const)));
    signal?.throwIfAborted();
    active = pages;
    const rows: number[][] = [];
    if (!drawTrees) return rows;
    const limit = treeLimit(mobile);
    // Explore small concentric rectangles first. Dense forests can fill the
    // entire instance budget without expanding every point in the 680 m disk.
    let inner = 0;
    for (let outer = Math.min(radius, mobile ? 300 : 520); ; outer = Math.min(radius, outer + 220)) {
      const extent = outer / metres + 2;
      for (const { x, y, key } of tiles) {
        const ox = u - x * 1024;
        const oy = v - y * 1024;
        const x0 = Math.max(0, Math.ceil((ox - extent - 4) / 9));
        const x1 = Math.min(side - 1, Math.floor((ox + extent - 4) / 9));
        const y0 = Math.max(0, Math.ceil((oy - extent - 4) / 9));
        const y1 = Math.min(side - 1, Math.floor((oy + extent - 4) / 9));
        if (x1 < x0 || y1 < y0) continue;
        const bytes = pages.get(key)!.mask;
        const start = treeSlot(x, y) * tileBytes;
        const id = x * tileCount + y;
        for (let i = x0; i <= x1; i++) {
          const last = i * side + y1;
          for (let j = i * side + y0; j <= last; j++) {
            if (!(bytes[start + (j >> 3)] & (1 << (j & 7)))) continue;
            const point = sample(id, j);
            const dx = (point.x - ox) * metres;
            const dy = (point.y - oy) * metres;
            const dist = dx * dx + dy * dy;
            if (
              dist <= outer * outer &&
              (!inner || dist > inner * inner) &&
              (!intersects || intersects(point.x + x * 1024, point.y + y * 1024))
            )
              rows.push([dx, dy, point.hash >>> 28]);
          }
        }
      }
      if (rows.length >= limit || outer === radius) break;
      inner = outer;
    }
    if (rows.length > limit) {
      rows.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);
      rows.length = limit;
    }
    return rows;
  }
  function visiblePlaces(corners: Point[]) {
    const inside = footprint(corners, 0.9);
    const result: MapRow[] = [];
    for (const [key, page] of active) {
      if (!page.points) {
        try {
          const data: unknown = JSON.parse(new TextDecoder().decode(page.rows));
          if (!Array.isArray(data)) throw Error('Invalid place list');
          page.points = data;
        } catch {
          // A damaged directory must not prevent the other pages from drawing.
          active.delete(key);
          cache.delete(key);
          continue;
        }
      }
      for (const row of page.points) {
        const [x, y] = project(row[0] / 100000, row[1] / 100000);
        if (inside(x, y)) result.push(row);
      }
    }
    return result;
  }
  return {
    localTrees,
    visiblePlaces,
    release: () => active.clear(),
    clear() {
      active.clear();
      cache.clear();
    },
    size: () => cache.size,
    decoded: () => active.size,
  };
}
