import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnalyticsPost } from '../page-view/handler.ts';

const siteUrl = 'https://hizliulasim.com';
const endpoint = siteUrl + '/api/analytics/aggregate';
const config = { wpApi: 'https://cms.example.com/wp-json/wp/v2/', siteUrl, secret: 'test-secret' };
const sample = { group: 'directions', clicks: 1, routes: 2, depth: 50, active: 40, idle: 5, engaged: 1 };
const raw = JSON.stringify(sample);
const request = (body = raw, headers: Record<string, string> = {}, url = endpoint) => new Request(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: siteUrl, 'Sec-Fetch-Site': 'same-origin', ...headers },
  body,
});

test('sends only the seven fixed metrics to the separate CMS route', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createAnalyticsPost('aggregate', { ...config, fetchImpl });
  const response = await post(request(raw, {
    Cookie: 'secret=1', Referer: siteUrl + '/?q=test', 'X-Forwarded-For': '192.0.2.11',
    'X-Hizliulasim-Analytics-Tab': 'tab', 'X-Hizliulasim-Analytics-Path': '/yol-tarifi',
    'X-Hizliulasim-Analytics-Source': 'google', 'User-Agent': 'browser',
  }));
  assert.equal(response.status, 204);
  assert.match(response.headers.get('Cache-Control')!, /no-store/);
  assert.equal(fetchImpl.mock.callCount(), 1);
  const [url, init] = fetchImpl.mock.calls[0].arguments;
  assert.equal(String(url), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/aggregate');
  assert.deepEqual(JSON.parse(String(init?.body)), sample);
  assert.deepEqual([...new Headers(init?.headers)], [
    ['content-type', 'application/json'], ['x-hizliulasim-analytics-key', 'test-secret'],
  ]);
  assert.equal(init?.credentials, 'omit');
  assert.equal(init?.referrerPolicy, 'no-referrer');
  assert.equal(init?.redirect, 'error');
});

test('refuses identifiers, mixed payloads, duplicate keys, oversized and cross-origin requests', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>();
  const post = createAnalyticsPost('aggregate', { ...config, fetchImpl });
  for (const extra of ['tab', 'source', 'path', 'events', 'destination', 'lat', 'time', 'ua', 'type']) {
    assert.equal((await post(request(JSON.stringify({ ...sample, [extra]: 'private' })))).status, 400);
  }
  for (const bad of [
    request('{"group":"home",' + raw.slice(1)), request(' '.repeat(513) + raw), request('null'),
    request(raw, { 'Content-Type': 'text/plain' }), request(raw, { 'Content-Encoding': 'gzip' }),
    request(raw, {}, endpoint + '?private'), request('{"type":"choice","choice":"accepted","map":"rejected"}'),
  ]) assert.equal((await post(bad)).status, 400);
  assert.equal((await post(request(raw, { Origin: 'https://other.example' }))).status, 403);
  assert.equal((await post(request(raw, { 'Sec-Fetch-Site': 'cross-site' }))).status, 403);
  assert.equal((await createAnalyticsPost('activity', { ...config, fetchImpl })(request())).status, 400);
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('never replays a failed or ambiguous write', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 500 }));
  const post = createAnalyticsPost('aggregate', { ...config, fetchImpl });
  assert.equal((await post(request())).status, 502);
  assert.equal(fetchImpl.mock.callCount(), 1);
  fetchImpl.mock.mockImplementation(async () => { throw new Error('offline'); });
  assert.equal((await post(request())).status, 502);
  assert.equal(fetchImpl.mock.callCount(), 2);
});

test('counts map providers without sending the location, referrer or a tab identifier', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createAnalyticsPost('guide-map-click', { ...config, fetchImpl });
  const click = (body: string, headers: Record<string, string> = {}) =>
    request(body, headers, siteUrl + '/api/analytics/guide-map-click');
  for (const provider of ['google', 'yandex']) {
    const response = await post(click(JSON.stringify({ provider }), { Referer: siteUrl + '/rehber?private', Cookie: 'user=secret' }));
    assert.equal(response.status, 204);
    const [url, init] = fetchImpl.mock.calls.at(-1)!.arguments;
    assert.equal(String(url), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/guide-map-click');
    assert.deepEqual(JSON.parse(String(init?.body)), { provider });
    assert.deepEqual([...new Headers(init?.headers).keys()], ['content-type', 'x-hizliulasim-analytics-key']);
  }
  for (const body of ['{"provider":"other"}', '{"provider":"google","x":1}', '{"provider":"google","provider":"yandex"}', ' '.repeat(32) + '{"provider":"google"}']) {
    assert.equal((await post(click(body))).status, 400);
  }
  assert.equal((await post(click('{"provider":"google"}', { Origin: 'https://other.example' }))).status, 403);
  assert.equal(fetchImpl.mock.callCount(), 2);
});

test('forwards complete screen metrics without cookies, raw device data or identifiers', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createAnalyticsPost('aggregate', { ...config, fetchImpl });
  const screen = { ...sample, active: 2, idle: 0, depth: 10, device: 'mobile', resumed: 0,
    results: 1, schedule: 0, guideRoute: 0, guideMap: 0, stop: 'none', wait: 0 };
  const body = JSON.stringify(screen);
  const response = await post(request(body, { 'User-Agent': 'private', Cookie: 'private', 'Referer': siteUrl + '/private' }));
  assert.equal(response.status, 204);
  const [, init] = fetchImpl.mock.calls[0].arguments;
  assert.deepEqual(JSON.parse(String(init?.body)), screen);
  assert.deepEqual([...new Headers(init?.headers).keys()], ['content-type', 'x-hizliulasim-analytics-key']);
  for (const bad of ['{"device":"desktop",' + body.slice(1), JSON.stringify({ ...screen, ua: 'private' }),
    JSON.stringify({ ...screen, device: 'iPhone' }), JSON.stringify({ ...screen, results: 3 })]) {
    assert.equal((await post(request(bad))).status, 400);
  }
  assert.equal(fetchImpl.mock.callCount(), 1);
});
