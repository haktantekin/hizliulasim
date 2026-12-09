import { createHmac, timingSafeEqual } from 'node:crypto';
import { parseLiveJourneyView, type LiveJourneySnapshot, type LiveJourneyView } from '../../../../lib/transit/live-journey.ts';

const defaultWpApi = 'https://cms.hizliulasim.com/wp-json';
const lifetimeMs = 4 * 60 * 60 * 1_000;
const idleMs = 120_000;
const updateIntervalMs = 3_000;
const maxMemoryJourneys = 128;

export type LiveJourneyOperation =
  | { operation: 'create' | 'update'; key: string; writer: string; snapshot: LiveJourneySnapshot }
  | { operation: 'read'; key: string }
  | { operation: 'end'; key: string; writer: string };

type LiveJourneyStorageResult =
  | { status: 200 | 201; view: LiveJourneyView }
  | { status: 204 | 404 | 429 | 503 };

export type LiveJourneyStorage = (
  command: LiveJourneyOperation, issuedAt: number,
) => Promise<LiveJourneyStorageResult>;

function isActive(view: LiveJourneyView, now: number) {
  return now < view.expiresAt && now < view.updatedAt + idleMs;
}

export function createMemoryLiveJourneyStorage(): LiveJourneyStorage {
  const journeys = new Map<string, { writer: string; hardExpiresAt: number; view: LiveJourneyView }>();

  return async (command, now) => {
    const { key, operation } = command;
    if (operation === 'create') {
      for (const [storedKey, entry] of journeys) {
        if (!isActive(entry.view, now)) journeys.delete(storedKey);
      }
      if (journeys.has(key) || journeys.size >= maxMemoryJourneys) return { status: 503 };

      const hardExpiresAt = now + lifetimeMs;
      const view = { snapshot: command.snapshot, updatedAt: now, expiresAt: now + idleMs };
      journeys.set(key, { writer: command.writer, hardExpiresAt, view });
      return { status: 201, view };
    }

    const entry = journeys.get(key);
    if (!entry) return { status: 404 };
    if (!isActive(entry.view, now)) {
      journeys.delete(key);
      return { status: 404 };
    }

    if (operation === 'read') return { status: 200, view: entry.view };
    const writer = Buffer.from(command.writer, 'hex');
    const storedWriter = Buffer.from(entry.writer, 'hex');
    if (writer.length !== storedWriter.length || !timingSafeEqual(writer, storedWriter)) return { status: 404 };

    if (operation === 'end') {
      journeys.delete(key);
      return { status: 204 };
    }

    if (now < entry.view.updatedAt + updateIntervalMs) return { status: 429 };
    entry.view = { snapshot: command.snapshot, updatedAt: now, expiresAt: Math.min(entry.hardExpiresAt, now + idleMs) };
    return { status: 200, view: entry.view };
  };
}

export function getLiveJourneySecret(
  dedicated = process.env.LIVE_JOURNEY_SECRET,
  revalidation = process.env.REVALIDATION_SECRET,
): string {
  const dedicatedKey = dedicated?.trim();
  if (dedicatedKey) return dedicatedKey;
  const revalidationKey = revalidation?.trim();
  return revalidationKey
    ? createHmac('sha256', revalidationKey).update('hizliulasim/transit/live-journey/v1').digest('hex')
    : '';
}

function getWordPressUrl(wpApi: string): URL | null {
  if (!URL.canParse(wpApi)) return null;
  const url = new URL(wpApi);
  const apiRoot = url.pathname.replace(/\/wp\/v2\/?$/u, '').replace(/\/$/u, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
    || !apiRoot.endsWith('/wp-json')) return null;

  url.pathname = `${apiRoot}/hizliulasim/v1/live-journey`;
  return url;
}

export function createWordPressLiveJourneyStorage({
  secret,
  wpApi = process.env.NEXT_PUBLIC_WP_API_URL?.trim() || defaultWpApi,
  fetchImpl = fetch,
}: {
  secret: string;
  wpApi?: string;
  fetchImpl?: typeof fetch;
}): LiveJourneyStorage {
  const endpoint = getWordPressUrl(wpApi);

  return async (command, issuedAt) => {
    if (!endpoint || !secret) return { status: 503 };

    try {
      const body = JSON.stringify({ issuedAt, ...command });
      const signature = createHmac('sha256', secret).update(body).digest('hex');
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hizliulasim-Journey-Signature': signature },
        body,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: AbortSignal.timeout(6_000),
      });
      const status = response.status;
      if (status === 404 || status === 429) {
        const error = await response.json() as { code?: unknown } | null;
        const expectedCode = status === 404 ? 'live_journey_missing' : 'live_journey_update_limited';
        return { status: error?.code === expectedCode ? status : 503 };
      }
      if (command.operation === 'end') return { status: status === 204 ? 204 : 503 };
      if (status !== (command.operation === 'create' ? 201 : 200)) return { status: 503 };

      const view = parseLiveJourneyView(await response.json());
      if (!view) return { status: 503 };
      if (!isActive(view, issuedAt)) return { status: 404 };
      return { status, view };
    } catch {
      return { status: 503 };
    }
  };
}
