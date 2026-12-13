import { normalizeGuideLocation } from '../lib/guideLocation.ts';
import type { TransitMapPoint } from '../lib/transit/points.ts';
import { coordinatesInRouteSearchArea } from '../lib/transit/route-search-area.ts';

export type GuideSnapshot = {
  version: 1;
  generatedAt: string;
  count: number;
  points: TransitMapPoint[];
};

const directory = 'https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-guides/';
export const guideRefreshSeconds = 300;
const path = /^\/ulasim-rehberi\/(?:(?:[a-z0-9_-]|%[a-f0-9]{2})+\/)?(?:[a-z0-9_-]|%[a-f0-9]{2})+$/i;

export function parseGuideSnapshot(value: unknown): GuideSnapshot {
  const doc = value as Partial<GuideSnapshot> | null;
  if (doc?.version !== 1 || !Array.isArray(doc.points) || !doc.points.length
    || doc.count !== doc.points.length || typeof doc.generatedAt !== 'string'
    || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(doc.generatedAt)
    || !Number.isFinite(Date.parse(doc.generatedAt)) || Date.parse(doc.generatedAt) > Date.now() + 300_000) {
    throw new Error('Invalid guide snapshot');
  }
  let lastId = 0;
  const points = doc.points.map(point => {
    const { id, latitude, longitude, href, name } = point ?? {};
    const number = Number(id);
    if (!Number.isSafeInteger(number) || number <= lastId || String(number) !== id
      || typeof name !== 'string' || !name.trim() || typeof href !== 'string' || !path.test(href)
      || !coordinatesInRouteSearchArea(latitude, longitude) || !normalizeGuideLocation(number, latitude, longitude)) {
      throw new Error('Invalid guide point');
    }
    lastId = number;
    return { id, name, latitude, longitude, href };
  });
  return { version: 1, generatedAt: doc.generatedAt, count: points.length, points };
}

// Share work inside the data cache callback. A stale Next cache hit can resolve
// before its background refresh completes, so sharing the outer call is insufficient.
export function createGuideSource(bundled: GuideSnapshot, fetchImpl = fetch) {
  let latest = bundled;
  let pending: Promise<GuideSnapshot> | undefined;
  let retryAfter = 0;

  function remember(snapshot: GuideSnapshot) {
    if (snapshot.generatedAt >= latest.generatedAt) latest = snapshot;
    return latest;
  }

  async function read(file: string, windowId: number) {
    // The CMS proxy caches even the 404 that precedes initial publication.
    // Rotate its key once per refresh window, never once per stop or visitor.
    const response = await fetchImpl(directory + file + '?v=' + windowId, {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(1000),
    });
    if (!response.ok) throw new Error('Guide file unavailable');
    return parseGuideSnapshot(await response.json());
  }

  async function refresh() {
    const windowId = Math.floor(Date.now() / (guideRefreshSeconds * 1000));
    try {
      return remember(await read('points.json', windowId));
    } catch {
      // A warm worker already has a validated copy. Only a cold one needs the backup.
      if (latest === bundled) {
        const previous = await read('previous.json', windowId).catch(() => null);
        if (previous) remember(previous);
      }
      return latest;
    } finally {
      retryAfter = Date.now() + 30_000;
    }
  }

  return {
    remember,
    refresh() {
      if (Date.now() < retryAfter) return Promise.resolve(latest);
      return pending ??= refresh().finally(() => { pending = undefined; });
    },
  };
}
