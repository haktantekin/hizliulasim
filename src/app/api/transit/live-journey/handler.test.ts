import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import test from 'node:test';
import { liveJourneyApiPath, type LiveJourneySnapshot } from '../../../../lib/transit/live-journey.ts';
import { createLiveJourneyHandler } from './handler.ts';
import { createMemoryLiveJourneyStorage, createWordPressLiveJourneyStorage, getLiveJourneySecret } from './storage.ts';

const origin = 'https://hizliulasim.com';
const endpoint = `${origin}${liveJourneyApiPath}`;
const start = Date.parse('2026-12-01T12:00:00Z');
const lifetimeMs = 4 * 60 * 60 * 1_000;
const idleMs = 120_000;
const initial: LiveJourneySnapshot = { stage: 'walk', title: 'Durağa yürü', position: null, steps: [] };
const moved: LiveJourneySnapshot = { stage: 'board', title: 'Otobüse bin', nextLine: '89M', position: null, steps: [] };

type Created = { readToken: string; writeToken: string; expiresAt: number };

function request(method: string, token?: string, snapshot?: unknown, url = endpoint, from = origin) {
  const headers = new Headers({ Origin: from, 'Sec-Fetch-Site': 'same-origin' });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (snapshot !== undefined) headers.set('Content-Type', 'application/json');
  return new Request(url, { method, headers, body: snapshot === undefined ? undefined : JSON.stringify(snapshot) });
}

function setup() {
  let clock = start;
  const handle = createLiveJourneyHandler({ storage: createMemoryLiveJourneyStorage(), now: () => clock });
  return { handle, advance: (ms: number) => { clock += ms; } };
}

async function create(handle: ReturnType<typeof createLiveJourneyHandler>) {
  const reply = await handle(request('POST', undefined, { ...initial, privateNote: 'discard' }));
  assert.equal(reply.status, 201);
  assert.equal(reply.headers.get('cache-control'), 'private, no-store');
  const created: Created = await reply.json();
  assert.match(created.readToken, /^[A-Za-z0-9_-]{32}$/);
  assert.match(created.writeToken, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(created.readToken, created.writeToken);
  assert.equal(created.expiresAt, start + idleMs);
  return { ...created, publisherToken: `${created.readToken}.${created.writeToken}` };
}

test('the read key allows only a private sanitized view', async () => {
  const { handle } = setup();
  const { readToken, publisherToken, expiresAt } = await create(handle);
  const guest = await handle(new Request(endpoint, { headers: { Authorization: `Bearer ${readToken}` } }));
  assert.equal(guest.status, 200);
  assert.equal(guest.headers.get('cache-control'), 'private, no-store');
  assert.equal(guest.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(await guest.json(), { snapshot: initial, updatedAt: start, expiresAt });
  assert.equal((await handle(request('GET', publisherToken))).status, 404);
  assert.equal((await handle(request('PUT', readToken, moved))).status, 404);
  assert.equal((await handle(request('DELETE', readToken))).status, 404);
  assert.equal((await handle(request('PUT', `${readToken}.${readToken}`, moved))).status, 404);
});

test('updates are throttled and ending a share prevents a delayed update from restoring it', async () => {
  const { handle, advance } = setup();
  const { readToken, publisherToken } = await create(handle);
  const early = await handle(request('PUT', publisherToken, moved));
  assert.equal(early.status, 429);
  assert.equal(early.headers.get('retry-after'), '3');

  advance(3_000);
  const updated = await handle(request('PUT', publisherToken, moved));
  assert.equal(updated.status, 200);
  assert.deepEqual(await updated.json(), { snapshot: moved, updatedAt: start + 3_000, expiresAt: start + 3_000 + idleMs });
  assert.equal((await handle(request('DELETE', publisherToken))).status, 204);
  assert.equal((await handle(request('GET', readToken))).status, 404);
  advance(3_000);
  assert.equal((await handle(request('PUT', publisherToken, moved))).status, 404);
  assert.equal((await handle(request('DELETE', publisherToken))).status, 404);
});

test('reader polling never extends the 120-second idle deadline', async () => {
  const { handle, advance } = setup();
  const { readToken, publisherToken } = await create(handle);
  advance(119_999);
  assert.equal((await handle(request('GET', readToken))).status, 200);
  advance(1);
  assert.equal((await handle(request('GET', readToken))).status, 404);
  assert.equal((await handle(request('PUT', publisherToken, moved))).status, 404);
});

test('regular updates do not extend the absolute four-hour deadline', async () => {
  const { handle, advance } = setup();
  const { readToken, publisherToken } = await create(handle);
  for (let elapsed = 60_000; elapsed < lifetimeMs; elapsed += 60_000) {
    advance(60_000);
    const updated = await handle(request('PUT', publisherToken, moved));
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).expiresAt, start + Math.min(elapsed + idleMs, lifetimeMs));
  }
  advance(60_000);
  assert.equal((await handle(request('GET', readToken))).status, 404);
});

test('query strings, cross-origin writes, malformed input and oversized bodies are rejected', async () => {
  const { handle } = setup();
  assert.equal((await handle(request('GET', undefined, undefined, `${endpoint}?token=discard`))).status, 400);
  assert.equal((await handle(request('POST', undefined, initial, endpoint, 'https://another.example'))).status, 403);
  assert.equal((await handle(request('POST', undefined, initial, endpoint, 'null'))).status, 403);
  assert.equal((await handle(request('POST'))).status, 415);
  assert.equal((await handle(request('POST', undefined, { ...initial, stage: 'finished' }))).status, 400);
  assert.equal((await handle(request('POST', undefined, { ...initial, extra: 'ő'.repeat(50_000) }))).status, 413);
});

test('creation has a per-instance limit and production cannot silently fall back to memory', async () => {
  const { handle, advance } = setup();
  for (let requestIndex = 0; requestIndex < 6; requestIndex++) {
    assert.equal((await handle(request('POST', undefined, initial))).status, 201);
  }
  assert.equal((await handle(request('POST', undefined, initial))).status, 429);
  advance(60_000);
  assert.equal((await handle(request('POST', undefined, initial))).status, 201);

  const unavailable = createLiveJourneyHandler({});
  assert.equal((await unavailable(request('POST', undefined, initial))).status, 503);
  const local = createLiveJourneyHandler({ storage: createMemoryLiveJourneyStorage(), localOnly: true });
  assert.equal((await local(request('POST', undefined, initial))).status, 503);
  const localhost = 'http://127.0.0.1:3210';
  assert.equal((await local(request('POST', undefined, initial, `${localhost}${liveJourneyApiPath}`, localhost))).status, 201);
  const normalized = request('POST', undefined, initial, `http://localhost:3210${liveJourneyApiPath}`, localhost);
  normalized.headers.set('Host', '127.0.0.1:3210');
  assert.equal((await local(normalized)).status, 201);
  const external = request('POST', undefined, initial, `http://localhost:3210${liveJourneyApiPath}`, 'http://localhost:3210');
  external.headers.set('Host', 'another.example:3210');
  assert.equal((await local(external)).status, 503);
});

test('WordPress receives one signed JSON body with hashed capabilities and distinguishes storage errors', async () => {
  const secret = getLiveJourneySecret('', 'test-revalidation-secret');
  assert.equal(secret, createHmac('sha256', 'test-revalidation-secret')
    .update('hizliulasim/transit/live-journey/v1').digest('hex'));
  const received: Record<string, unknown>[] = [];
  const store = createWordPressLiveJourneyStorage({
    secret,
    wpApi: 'https://cms.example/wp-json/wp/v2/',
    fetchImpl: async (url, options) => {
      assert.equal(String(url), 'https://cms.example/wp-json/hizliulasim/v1/live-journey');
      assert.equal(options?.method, 'POST');
      assert.equal(options?.credentials, 'omit');
      assert.equal(options?.redirect, 'error');
      const body = String(options?.body);
      assert.equal(new Headers(options?.headers).get('X-Hizliulasim-Journey-Signature'),
        createHmac('sha256', secret).update(body).digest('hex'));
      const signed = JSON.parse(body);
      received.push(signed);
      if (signed.operation === 'create') {
        return Response.json({ snapshot: initial, updatedAt: start, expiresAt: start + idleMs }, { status: 201 });
      }
      return Response.json({ code: received.length === 2 ? 'live_journey_missing' : 'rest_no_route' }, { status: 404 });
    },
  });
  const handle = createLiveJourneyHandler({ storage: store, now: () => start });
  const { readToken, writeToken } = await create(handle);
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  assert.deepEqual(received[0], { operation: 'create', issuedAt: start, key: hash(readToken), writer: hash(writeToken), snapshot: initial });
  assert.equal((await handle(request('GET', readToken))).status, 404);
  assert.deepEqual(received[1], { operation: 'read', issuedAt: start, key: hash(readToken) });
  assert.equal((await handle(request('GET', readToken))).status, 503);
});
