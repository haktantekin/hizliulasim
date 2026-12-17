import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTrafficObserver } from './trafficCheck.ts';

const id = 'c9db6739-c308-4d52-bd08-0dd6c6d8500c';
const basic = new Response(null, { status: 204, headers: { 'X-Hizliulasim-Analytics-Check': 'basic' } });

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
