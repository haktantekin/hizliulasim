import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createActivitySession, createActivitySender } from './activityTracker.ts';
import { readActivity } from '../app/api/analytics/activity/payload.ts';

const id = '267db32b-b25e-4747-ae46-e521fe63bd90';
const origin = 'https://hizliulasim.com';
const session = () => createActivitySession(id, 'google');

test('never records private paths, form values, URL parameters, fragments, or offsite targets', async () => {
  const tracker = session();
  for (const url of ['/canli-yolculuk', '/profil', '/u/private', '/yol-tarifi?o=41,29', '/api/test']) {
    assert.equal(tracker.page(url, 0), null);
  }
  const page = tracker.page('/yol-tarifi', 0)!;
  page.click(origin + '/u/private', origin, 1);
  page.click('tel:12345', origin, 2);
  page.click('https://outside.test?data=private', origin, 3);
  page.click('/otobus-hatlari/500t?o=41,29#private', origin, 4);
  page.click('/otobus-duraklari/abc-123#private', origin, 5);
  page.action({ kind: 'favorite', value: 'private' }, 6);
  page.action('private', 7);
  page.action('route_result', 8);
  const packet = page.batch(1000)!;
  assert.deepEqual(packet.events.map(event => event.kind), ['view', 'external', 'link', 'line', 'link', 'stop', 'route_result']);
  assert.deepEqual(packet.events.map(event => event.target).filter(Boolean), ['/otobus-hatlari/500t', '/otobus-duraklari/abc-123']);
  const body = JSON.stringify(packet);
  assert.doesNotMatch(body, /private|outside|41,29|12345/);
  assert.deepEqual(await readActivity(new Request(origin + '/api/analytics/activity', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
  })), packet);
});

test('splits active and idle time at 30 seconds, suppresses idle samples, and excludes hidden time', () => {
  const page = session().page('/', 0)!;
  assert.equal(page.batch(0)?.events[0].kind, 'view');
  assert.equal(page.batch(10_000)?.active, 10);
  const idle = page.batch(32_000)!;
  assert.deepEqual([idle.active, idle.idle, idle.idleFor], [30, 2, 32]);
  assert.deepEqual(idle.events, [{ kind: 'idle', ago: 2 }]);
  assert.equal(page.batch(42_000), null);
  assert.equal(page.batch(92_000)?.idle, 62);
  page.interact(93_000);
  page.visibility(false, 95_000);
  page.visibility(false, 96_000);
  assert.deepEqual(page.batch(95_000)?.events.map(e => e.kind), ['resume', 'hidden']);
  page.action('map_open', 100_000);
  assert.equal(page.batch(150_000), null);
  page.visibility(true, 200_000);
  const resumed = page.batch(205_000)!;
  assert.deepEqual([resumed.active, resumed.idle, resumed.idleFor], [37, 63, 5]);
  assert.deepEqual(resumed.events, [{ kind: 'resume', ago: 5 }]);
});

test('guide read requires an article, scroll, and active time and fires once per visit', () => {
  const tracker = session();
  const page = tracker.page('/ulasim-rehberi/ornek', 0)!;
  assert.deepEqual(page.batch(30_000, true)?.events.map(e => e.kind), ['view', 'idle']);
  for (const percent of [25, 42, 50, 64, 74]) page.depth(percent, 36_000);
  assert.deepEqual(page.batch(36_000, true)?.events.map(e => e.kind), ['resume', 'scroll']);
  page.depth(75, 37_000);
  page.depth(38, 38_000);
  assert.deepEqual(page.batch(40_000, false)?.events.map(e => e.kind), ['scroll']);
  const read = page.batch(42_000, true)!;
  assert.equal(read.scroll, 75);
  assert.deepEqual(read.events.map(e => e.kind), ['guide_read']);
  page.depth(104, 48_000);
  assert.deepEqual(page.batch(49_000, true)?.events.map(e => e.kind), ['scroll']);
  const next = tracker.page('/saat-bilgileri/ornek', 50_000)!;
  next.depth(100, 51_000);
  const batch = next.batch(52_000, true)!;
  assert.deepEqual(batch.events.map(e => e.kind), ['view', 'schedule', 'scroll']);
  assert.equal(batch.seq, read.seq + 2);
  assert.equal(batch.active, 2);
  assert.equal(batch.idle, 0);
});

test('caps samples and prevents passive map and result events from prolonging active time', () => {
  const page = session().page('/yol-tarifi', 0)!;
  for (let i = 0; i < 50; i++) page.action(i % 2 ? 'map_open' : 'route_result', i * 1000);
  const packet = page.batch(100_000_000)!;
  assert.equal(packet.active, 30);
  assert.equal(packet.idle, 86_400);
  assert.equal(packet.events.length, 12);
  assert.ok(packet.events.every(event => event.ago === 60));
});

test('serializes page transitions, omits credentials and referrers, and clears the queue on withdrawal', async t => {
  const calls: Request[] = [];
  let finish!: () => void;
  const delay = new Promise<void>(resolve => { finish = resolve; });
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    calls.push(new Request(origin + path, init));
    if (calls.length === 1) await delay;
    return new Response(null, { status: 204 });
  });
  const send = createActivitySender();
  const tracker = session();
  const page = tracker.page('/ulasim-rehberi', 0)!;
  const first = send(page.batch(0));
  await send(page.batch(10_000));
  assert.equal(calls.length, 1);
  await send(tracker.forget());
  finish();
  await first;
  await send(page.batch(20_000));
  assert.equal(calls.length, 2);
  for (const request of calls) {
    assert.equal(request.credentials, 'omit');
    assert.equal(request.referrerPolicy, 'no-referrer');
    assert.equal(request.keepalive, true);
    assert.equal(request.redirect, 'error');
  }
  assert.deepEqual(await readActivity(calls[1]), { type: 'forget', tab: id });
});

test('excluded activity never enters the live report and revocation bypasses a pending or negative check', async t => {
  const payloads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    payloads.push(JSON.parse(String(init.body)).type);
    return new Response(null, { status: 204 });
  });
  const tracker = session();
  const page = tracker.page('/', 0)!;
  const denied = createActivitySender(() => false);
  await denied(page.batch(0));
  await denied(page.batch(10_000), true);
  assert.deepEqual(payloads, []);
  await denied(tracker.forget());
  let accept!: (allow: boolean) => void;
  const pending = new Promise<boolean>(resolve => { accept = resolve; });
  const send = createActivitySender(() => pending);
  const batch = send(page.batch(20_000));
  await send(tracker.forget());
  accept(true);
  await batch;
  assert.deepEqual(payloads, ['forget', 'forget']);
});

test('retries a transient withdrawal error once and never replays regular events', async t => {
  const statuses = [502, 503, 204, 403];
  const payloads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    payloads.push(JSON.parse(String(init.body)).type);
    return new Response(null, { status: statuses.shift() });
  });
  const send = createActivitySender();
  const tracker = session();
  await send(tracker.page('/', 0)!.batch(0));
  await send(tracker.forget());
  assert.deepEqual(payloads, ['activity', 'forget', 'forget']);
  await createActivitySender()(tracker.forget());
  assert.equal(payloads.length, 4);
});

test('groups rapid scroll thresholds while retaining the deepest scroll and separate gestures', () => {
  const page = session().page('/', 0)!;
  page.depth(25, 200);
  page.depth(50, 230);
  page.depth(75, 260);
  page.depth(100, 2600);
  const batch = page.batch(3000)!;
  assert.equal(batch.scroll, 100);
  assert.deepEqual(batch.events.map(event => event.kind), ['view', 'scroll', 'scroll']);
});
