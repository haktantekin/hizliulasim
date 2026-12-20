import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStatisticsFilter, createTrafficObserver, reportAnonymousStatistic } from './trafficCheck.ts';

const id = 'c9db6739-c308-4d52-bd08-0dd6c6d8500c';
const basic = new Response(null, { status: 204, headers: { 'X-Hizliulasim-Analytics-Check': 'basic' } });

test('a scan discovered later overrides an earlier clear response and suppresses secondary metrics', async t => {
  const filter = createStatisticsFilter();
  const send = t.mock.fn(async () => new Response(null, { status: 204 }));
  const observe = createTrafficObserver({ currentPath: () => '/', init: async () => {}, send, complete: filter.complete });
  await observe(basic, id);
  assert.equal(await filter.allowed(), true);
  await observe(new Response(null, { status: 204, headers: { 'X-Hizliulasim-Analytics-Events': 'omit' } }), id);
  await observe(basic, id);
  assert.equal(await filter.allowed(), false);
  assert.equal(send.mock.callCount(), 1);
});

test('the actual Basic response suppresses queued and later anonymous events without tagging them', async (t) => {
  const filter = createStatisticsFilter();
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  const observe = createTrafficObserver({
    currentPath: () => '/yol-tarifi', complete: filter.complete, init: async () => {},
    send: async () => new Response(null, { status: 204, headers: { 'X-Hizliulasim-Analytics-Events': 'omit' } }),
  });
  const waiting = [
    reportAnonymousStatistic('/api/analytics/activity', { type: 'choice' }, filter.allowed),
    reportAnonymousStatistic('/api/analytics/guide-map-click', { provider: 'google' }, filter.allowed),
    reportAnonymousStatistic('/api/analytics/aggregate', { group: 'stops' }, filter.allowed),
  ];
  assert.equal(fetch.mock.callCount(), 0);
  await observe(basic, id);
  await Promise.all(waiting);
  filter.complete(false);
  await reportAnonymousStatistic('/api/analytics/aggregate', { group: 'lines' }, filter.allowed);
  assert.equal(fetch.mock.callCount(), 0);
});

test('unflagged and inconclusive traffic keeps independent anonymous measurements with no extra identity', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  const filter = createStatisticsFilter();
  const sample = { provider: 'google' };
  const pending = reportAnonymousStatistic('/api/analytics/guide-map-click', sample, filter.allowed);
  assert.equal(fetch.mock.callCount(), 0);
  filter.complete(false);
  await pending;
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.ok(init);
  assert.equal(url, '/api/analytics/guide-map-click');
  assert.deepEqual(JSON.parse(String(init.body)), sample);
  assert.deepEqual(init.headers, { 'Content-Type': 'application/json' });
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.equal(init.keepalive, true);
  const timeout = createStatisticsFilter(1);
  await reportAnonymousStatistic('/api/analytics/aggregate', { group: 'lines' }, timeout.allowed);
  assert.equal(fetch.mock.callCount(), 2);
});

test('observes one accepted visit per document and Istanbul day without sending the page or referrer', async (t) => {
  const init = t.mock.fn(async () => {});
  const send = t.mock.fn<(url: string, options: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  const observe = createTrafficObserver({ init, send, currentPath: () => '/otobus-hatlari/89m' });
  const now = Date.parse('2026-12-17T20:59:59Z');
  await Promise.all([observe(basic, id, now), observe(basic, id, now)]);
  assert.equal(send.mock.callCount(), 1);
  const [url, options] = send.mock.calls[0].arguments;
  assert.equal(url, '/api/analytics/traffic-check');
  assert.equal(options.method, 'POST');
  assert.equal(options.body, id);
  assert.equal(options.headers, undefined);
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.redirect, 'error');
  await observe(basic, id, now + 1000);
  assert.equal(send.mock.callCount(), 2);
  assert.equal(init.mock.callCount(), 1);
});

test('inactive, failed and private views never start the challenge', async (t) => {
  const init = t.mock.fn(async () => {});
  const send = t.mock.fn<typeof fetch>();
  let path = '/';
  const observe = createTrafficObserver({ init, send, currentPath: () => path });
  await observe(new Response(null, { status: 204 }), id);
  await observe(new Response(null, { status: 502, headers: basic.headers }), id);
  path = '/canli-yolculuk';
  await observe(basic, id);
  assert.equal(init.mock.callCount(), 0);
  path = '/';
  const pending = observe(basic, id);
  path = '/profil';
  await pending;
  assert.equal(send.mock.callCount(), 0);
});

test('a blocked SDK or network never replays a visitor request', async (t) => {
  const send = t.mock.fn<typeof fetch>(async () => { throw new Error('offline'); });
  const deps = { currentPath: () => '/', send };
  await createTrafficObserver({ ...deps, init: async () => { throw new Error('blocked'); } })(basic, id);
  assert.equal(send.mock.callCount(), 0);
  const observe = createTrafficObserver({ ...deps, init: async () => {} });
  await observe(basic, id);
  await observe(basic, id);
  assert.deepEqual(send.mock.calls.map(call => call.arguments[0]), ['/api/analytics/traffic-check']);
});
