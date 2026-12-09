import { createHash, createHmac, randomBytes } from 'node:crypto';
import { isLiveJourneyToken, parseLiveJourneySnapshot } from '../../../../lib/transit/live-journey.ts';
import type { LiveJourneyStorage } from './storage.ts';

const maxSnapshotBytes = 96 * 1_024;
// WordPress bounds the signed JSON body as a whole, including the operation and digests.
const maxSanitizedSnapshotBytes = maxSnapshotBytes - 256;
const createWindowMs = 60_000;
const maxCreatesPerWindow = 6;
const maxCreateBuckets = 1_024;
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

function response(status: number, data?: unknown, retryAfter?: number) {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, noarchive',
  });
  if (retryAfter !== undefined) headers.set('Retry-After', String(retryAfter));
  return data === undefined ? new Response(null, { status, headers }) : Response.json(data, { status, headers });
}

function hash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function getLoopbackOrigin(request: Request, url: URL) {
  if (!loopbackHosts.has(url.hostname)) return null;

  // Next development can normalize Request.url to localhost while the browser uses 127.0.0.1.
  const expected = `${url.protocol}//${request.headers.get('host') || url.host}`;
  if (!URL.canParse(expected)) return null;
  const origin = new URL(expected);
  return loopbackHosts.has(origin.hostname) && origin.origin === expected && origin.port === url.port ? expected : null;
}

function isSameOrigin(request: Request, requestOrigin: string, siteOrigin?: string) {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  return Boolean(origin && (origin === requestOrigin || origin === siteOrigin) && (!fetchSite || fetchSite === 'same-origin'));
}

function bearerTokens(request: Request) {
  const authorization = request.headers.get('authorization');
  return authorization && /^Bearer /iu.test(authorization) ? authorization.slice(7).split('.', 3) : [];
}

async function readSnapshot(request: Request) {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    return { status: 415 } as const;
  }

  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null && !/^\d+$/u.test(declaredLength)) return { status: 400 } as const;
  if (declaredLength !== null && Number(declaredLength) > maxSnapshotBytes) return { status: 413 } as const;
  if (!request.body) return { status: 400 } as const;

  const reader = request.body.getReader();
  try {
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxSnapshotBytes) {
        await reader.cancel().catch(() => {});
        return { status: 413 } as const;
      }
      chunks.push(value);
    }

    const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes));
    const snapshot = parseLiveJourneySnapshot(JSON.parse(raw));
    if (!snapshot) return { status: 400 } as const;
    if (Buffer.byteLength(JSON.stringify(snapshot)) > maxSanitizedSnapshotBytes) return { status: 413 } as const;
    return { status: 200, snapshot } as const;
  } catch {
    return { status: 400 } as const;
  } finally {
    reader.releaseLock();
  }
}

function createRateLimit() {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const salt = randomBytes(32);
  return (request: Request, now: number) => {
    const address = process.env.VERCEL === '1'
      ? request.headers.get('x-vercel-forwarded-for')?.split(',', 1)[0].trim().slice(0, 128)
      : undefined;
    const key = createHmac('sha256', salt).update(address || 'unknown').digest('hex');
    const bucket = buckets.get(key);
    if (bucket && now < bucket.resetAt) {
      if (bucket.count >= maxCreatesPerWindow) return Math.ceil((bucket.resetAt - now) / 1_000);
      bucket.count++;
      return 0;
    }

    if (buckets.size >= maxCreateBuckets) {
      for (const [bucketKey, entry] of buckets) {
        if (now >= entry.resetAt) buckets.delete(bucketKey);
      }
      if (buckets.size >= maxCreateBuckets) return Math.ceil(createWindowMs / 1_000);
    }
    buckets.set(key, { count: 1, resetAt: now + createWindowMs });
    return 0;
  };
}

export function createLiveJourneyHandler({
  storage,
  localOnly = false,
  siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://hizliulasim.com',
  now = Date.now,
}: {
  storage?: LiveJourneyStorage;
  localOnly?: boolean;
  siteUrl?: string;
  now?: () => number;
}) {
  const limitCreate = createRateLimit();
  const siteOrigin = URL.canParse(siteUrl) ? new URL(siteUrl).origin : undefined;

  return async function handleLiveJourney(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.search) return response(400);
    const { method } = request;
    if (method !== 'GET' && method !== 'POST' && method !== 'PUT' && method !== 'DELETE') return response(405);
    const loopbackOrigin = getLoopbackOrigin(request, url);
    if (method !== 'GET' && !isSameOrigin(request, loopbackOrigin ?? url.origin, localOnly ? undefined : siteOrigin)) {
      return response(403);
    }

    const tokens = bearerTokens(request);
    const [readToken, writeToken] = tokens;
    const requiresWriter = method === 'PUT' || method === 'DELETE';
    if (method !== 'POST' && (tokens.length !== (requiresWriter ? 2 : 1) || !isLiveJourneyToken(readToken)
      || (requiresWriter && !isLiveJourneyToken(writeToken)))) return response(404);

    if (!storage || (localOnly && !loopbackOrigin)) return response(503);
    try {
      if (method === 'POST') {
        const retryAfter = limitCreate(request, now());
        if (retryAfter) return response(429, undefined, retryAfter);
        const body = await readSnapshot(request);
        if (body.status !== 200) return response(body.status);

        const readToken = randomBytes(24).toString('base64url');
        const writeToken = randomBytes(24).toString('base64url');
        const result = await storage({ operation: 'create', key: hash(readToken), writer: hash(writeToken),
          snapshot: body.snapshot }, now());
        if (result.status === 201) return response(201, { readToken, writeToken, expiresAt: result.view.expiresAt });
        return result.status === 429 ? response(429, undefined, 60) : response(503);
      }

      const key = hash(readToken);
      if (method === 'GET') {
        const result = await storage({ operation: 'read', key }, now());
        if (result.status === 200) return response(200, result.view);
        if (result.status === 404) return response(404);
        return result.status === 429 ? response(429, undefined, 3) : response(503);
      }

      const writer = hash(writeToken);
      if (method === 'DELETE') {
        const result = await storage({ operation: 'end', key, writer }, now());
        if (result.status === 204 || result.status === 404) return response(result.status);
        return result.status === 429 ? response(429, undefined, 3) : response(503);
      }

      const body = await readSnapshot(request);
      if (body.status !== 200) return response(body.status);
      const result = await storage({ operation: 'update', key, writer, snapshot: body.snapshot }, now());
      if (result.status === 200) return response(200, result.view);
      if (result.status === 404) return response(404);
      return result.status === 429 ? response(429, undefined, 3) : response(503);
    } catch {
      return response(503);
    }
  };
}
