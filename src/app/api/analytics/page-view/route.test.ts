import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnalyticsPost, createPageViewPost } from './handler.ts';
import { analyticsSourceHeader, classifyAnalyticsSource } from './source.ts';

const siteUrl = 'https://hizliulasim.com';
const route = `${siteUrl}/api/analytics/page-view`;
const tabHeader = 'X-Hizliulasim-Analytics-Tab';
const pathHeader = 'X-Hizliulasim-Analytics-Path';
const sequenceHeader = 'X-Hizliulasim-Analytics-Sequence';
const tabId = '5df9dc3a-27b3-4e50-878b-f9d04a4aa19b';
const config = {
  siteUrl,
  wpApi: 'https://cms.example.com/wp-json/wp/v2/',
  secret: 'test-analytics-key',
  vercelRuntime: false,
};

function request({ url = route, body, headers }: { url?: string; body?: string; headers?: HeadersInit } = {}) {
  return new Request(url, {
    method: 'POST',
    headers: headers ?? { Origin: siteUrl, 'Sec-Fetch-Site': 'same-origin' },
    body,
  });
}

test('sends a single bodyless count without visitor metadata', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createPageViewPost({ ...config, fetchImpl });
  const result = await post(request({ headers: {
    Origin: siteUrl,
    'Sec-Fetch-Site': 'same-origin',
    'Content-Length': '0',
    'User-Agent': 'visitor browser',
    'X-Forwarded-For': '203.0.113.10',
    'X-Real-IP': '203.0.113.10',
    Cookie: 'visitor=test',
    Referer: `${siteUrl}/yol-tarifi?private=example`,
    Authorization: 'Bearer client-token',
  } }));

  assert.equal(result.status, 204);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.equal(await result.text(), '');
  assert.equal(fetchImpl.mock.callCount(), 1);
  const [url, init] = fetchImpl.mock.calls[0].arguments;
  assert.equal(String(url), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/page-view');
  assert.equal(init?.body, undefined);
  assert.equal(init?.method, 'POST');
  assert.equal(init?.redirect, 'error');
  assert.equal(init?.cache, 'no-store');
  assert.equal(init?.credentials, 'omit');
  assert.equal(init?.referrerPolicy, 'no-referrer');
  assert.deepEqual([...new Headers(init?.headers)], [['x-hizliulasim-analytics-key', config.secret]]);
});

test('forwards only the analytics key and validated tab identifier to each dedicated endpoint', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  for (const event of ['page-view', 'presence'] as const) {
    const post = createAnalyticsPost(event, { ...config, fetchImpl });
    const response = await post(request({
      url: `${siteUrl}/api/analytics/${event}`,
      headers: { Origin: siteUrl, [tabHeader]: tabId, Cookie: 'visitor=test' },
    }));
    assert.equal(response.status, 204);
    const [url, init] = fetchImpl.mock.calls.at(-1)!.arguments;
    assert.equal(String(url), `https://cms.example.com/wp-json/hizliulasim/v1/analytics/${event}`);
    assert.equal(init?.body, undefined);
    assert.deepEqual([...new Headers(init?.headers)], [
      ['x-hizliulasim-analytics-key', config.secret],
      ['x-hizliulasim-analytics-tab', tabId],
    ]);
  }
  assert.equal(fetchImpl.mock.callCount(), 2);
});

test('requires a lowercase UUID v4 for presence and rejects invalid optional identifiers for page views', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>();
  const postPageView = createPageViewPost({ ...config, fetchImpl });
  const postPresence = createAnalyticsPost('presence', { ...config, fetchImpl });
  assert.equal((await postPresence(request({ url: `${siteUrl}/api/analytics/presence` }))).status, 400);

  for (const value of ['', 'visitor@example.com', tabId.toUpperCase(), tabId.replace('-4e50-', '-1e50-')]) {
    const headers = { Origin: siteUrl, [tabHeader]: value };
    assert.equal((await postPageView(request({ headers }))).status, 400);
    assert.equal((await postPresence(request({ headers, url: `${siteUrl}/api/analytics/presence` }))).status, 400);
  }
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('transmits only the Vercel country code for daily session page views', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const countryHeader = 'x-hizliulasim-analytics-country';
  const base = { Origin: siteUrl, [tabHeader]: tabId, [countryHeader]: 'DE', 'X-Real-IP': '192.0.2.1' };
  const post = createPageViewPost({ ...config, fetchImpl, vercelRuntime: true });
  const cases = [
    [post, request({ headers: { ...base, 'x-vercel-ip-country': 'TR' } }), 'TR'],
    [post, request({ headers: { ...base, 'x-vercel-ip-country': 'DE, TR' } }), null],
    [post, request({ headers: { ...base, [tabHeader]: '', 'x-vercel-ip-country': 'TR' } }), null],
    [createPageViewPost({ ...config, fetchImpl, vercelRuntime: false }),
      request({ headers: { ...base, 'x-vercel-ip-country': 'TR' } }), null],
    [createAnalyticsPost('presence', { ...config, fetchImpl, vercelRuntime: true }),
      request({ url: siteUrl + '/api/analytics/presence', headers: { ...base, 'x-vercel-ip-country': 'TR' } }), null],
  ] as const;
  for (const [handler, input, expected] of cases) {
    const response = await handler(input);
    if (input.headers.get(tabHeader) === '') {
      assert.equal(response.status, 400);
      continue;
    }
    assert.equal(response.status, 204);
    const forwarded = new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers);
    assert.equal(forwarded.get(countryHeader), expected);
    assert.equal(forwarded.get('x-real-ip'), null);
    assert.equal(forwarded.get('x-vercel-ip-country'), null);
  }
});

test('normalizes recognized public paths and discards unsuitable paths for both endpoints', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const postPageView = createPageViewPost({ ...config, fetchImpl });
  const postPresence = createAnalyticsPost('presence', { ...config, fetchImpl });

  for (const [input, expected] of [
    ['/', '/'],
    ['/yol-tarifi', '/yol-tarifi'],
    ['/Otobus-Hatlari/89M/', '/otobus-hatlari/89m'],
    ['/ulasim-rehberi/avmler/capacity-avm', '/ulasim-rehberi/avmler/capacity-avm'],
    ['/ulasim-rehberi/avmler/capacity-avm/extra', null],
    ['/ulasim-rehberi/avmler/%c3%b6zel', null],
    ['/ulasim-rehberi/avmler/' + 'a'.repeat(240), null],
    ['/yol-tarifi?lat=41', null],
    ['/yol-tarifi#secret', null],
    ['/canli-yolculuk', null],
    ['/u/person', null],
    ['/arama', null],
    ['/profil', null],
    ['/hesap-silme', null],
    ['/api/auth/google/callback', null],
    ['https://hizliulasim.com/yol-tarifi', null],
  ] as const) {
    const response = await postPageView(request({ headers: { Origin: siteUrl, [pathHeader]: input } }));
    assert.equal(response.status, 204);
    assert.equal(new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers).get(pathHeader), expected);
  }

  for (const [input, expected] of [['/Otobus-Hatlari/89M/', '/otobus-hatlari/89m'], ['/profil', null]] as const) {
    const response = await postPresence(request({
      url: `${siteUrl}/api/analytics/presence`,
      headers: { Origin: siteUrl, [tabHeader]: tabId, [pathHeader]: input },
    }));
    assert.equal(response.status, 204);
    assert.equal(new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers).get(pathHeader), expected);
  }
});

test('forwards valid page order with a tab for both views and heartbeats, including pathless activity', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const postPageView = createPageViewPost({ ...config, fetchImpl });
  const postPresence = createAnalyticsPost('presence', { ...config, fetchImpl });

  for (const sequence of ['1', '999999999']) {
    const response = await postPageView(request({ headers: {
      Origin: siteUrl, [tabHeader]: tabId, [sequenceHeader]: sequence, [pathHeader]: '/arama',
    } }));
    assert.equal(response.status, 204);
    const headers = new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers);
    assert.equal(headers.get(sequenceHeader), sequence);
    assert.equal(headers.get(pathHeader), null);
  }

  for (const sequence of ['0', '01', '-5', '1.5', '1000000000', '1,2', '']) {
    const response = await postPageView(request({ headers: {
      Origin: siteUrl, [tabHeader]: tabId, [sequenceHeader]: sequence,
    } }));
    assert.equal(response.status, 204);
    assert.equal(new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers).get(sequenceHeader), null);
  }

  const legacy = await postPageView(request({ headers: { Origin: siteUrl, [sequenceHeader]: '2' } }));
  assert.equal(legacy.status, 204);
  assert.equal(new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers).get(sequenceHeader), null);

  const heartbeat = await postPresence(request({
    url: `${siteUrl}/api/analytics/presence`,
    headers: { Origin: siteUrl, [tabHeader]: tabId, [sequenceHeader]: '2', [pathHeader]: '/u/visitor' },
  }));
  assert.equal(heartbeat.status, 204);
  const headers = new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers);
  assert.equal(headers.get(sequenceHeader), '2');
  assert.equal(headers.get(pathHeader), null);
});

test('classifies explicit campaign aliases first and falls back to named, other, or internal referrers', () => {
  for (const [query, referrer, expected] of [
    ['?utm_source=chatgpt.com', 'https://www.google.com/search?q=private', 'openai'],
    ['?utm_source=Google', 'https://www.bing.com/', 'google'],
    ['?utm_source=www.bing.com', 'https://www.hizliulasim.com/', 'bing'],
    ['?utm_source=unrecognized', 'https://www.google.com.tr/', 'google'],
    ['?utm_source=https://www.google.com', 'https://www.bing.com/', 'bing'],
    ['?utm_source=path/suffix.google.com', '', 'unattributed'],
    ['', 'https://chat.openai.com/c/private', 'openai'],
    ['', 'https://www.google.co.uk/', 'google'],
    ['', 'https://bing.com.example.com/', 'other'],
    ['', 'https://hizliulasim.com.example.com/', 'other'],
    ['', 'https://www.google.com@example.com/', 'other'],
    ['', 'https://cms.hizliulasim.com/', 'unattributed'],
    ['?utm_source=unrecognized', 'https://www.hizliulasim.com/arama?q=private', 'unattributed'],
    ['', 'android-app://com.google.android.googlequicksearchbox/', 'google'],
    ['', 'android-app://com.openai.chatgpt/https/chatgpt.com/', 'openai'],
    ['', 'android-app://com.openai.chatgpt.example/', 'unattributed'],
    ['', 'ios-app://com.openai.chatgpt/', 'unattributed'],
    ['', 'not an absolute URL', 'unattributed'],
    ['', '', 'unattributed'],
  ] as const) {
    assert.equal(classifyAnalyticsSource(query, referrer, 'hizliulasim.com'), expected);
  }
  assert.equal(classifyAnalyticsSource('', 'https://preview.example.com/', 'preview.example.com'), 'unattributed');
});

test('forwards only canonical source categories and only with a valid tab on both endpoints', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  for (const event of ['page-view', 'presence'] as const) {
    const post = createAnalyticsPost(event, { ...config, fetchImpl });
    const url = `${siteUrl}/api/analytics/${event}`;
    for (const source of ['google', 'openai', 'bing', 'other', 'unattributed', 'Google', 'chatgpt.com', 'openai,bing']) {
      const response = await post(request({ url, headers: {
        Origin: siteUrl, [tabHeader]: tabId, [analyticsSourceHeader]: source,
        Referer: 'https://example.com/private?utm_source=secret', 'X-Campaign-Source': 'secret',
      } }));
      assert.equal(response.status, 204);
      const headers = new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers);
      assert.equal(headers.get(analyticsSourceHeader), ['Google', 'chatgpt.com', 'openai,bing'].includes(source) ? null : source);
      assert.equal(headers.get('Referer'), null);
      assert.equal(headers.get('X-Campaign-Source'), null);
    }
  }
  const response = await createPageViewPost({ ...config, fetchImpl })(request({ headers: {
    Origin: siteUrl, [analyticsSourceHeader]: 'google',
  } }));
  assert.equal(response.status, 204);
  assert.equal(new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers).get(analyticsSourceHeader), null);
});

test('allows the canonical browser origin when a proxy rewrites the request URL', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createPageViewPost({ ...config, fetchImpl });
  const result = await post(request({ url: 'http://internal.example.com/api/analytics/page-view' }));
  assert.equal(result.status, 204);
  assert.equal(fetchImpl.mock.callCount(), 1);
});

test('rejects missing and cross-origin requests, including same-site cross-origin requests', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>();
  const post = createPageViewPost({ ...config, fetchImpl });
  for (const headers of [
    {},
    { Origin: 'https://external.example.com' },
    { Origin: 'null' },
    { Origin: siteUrl, 'Sec-Fetch-Site': 'same-site' },
  ] as HeadersInit[]) {
    assert.equal((await post(request({ headers }))).status, 403);
  }
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('rejects URL parameters and framed or typed bodies without reading them', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>();
  const post = createPageViewPost({ ...config, fetchImpl });

  for (const incoming of [
    request({ url: `${route}?private=example` }),
    request({ body: 'must not be read' }),
    request({ headers: { Origin: siteUrl, 'Content-Length': '1' } }),
    request({ headers: { Origin: siteUrl, 'Transfer-Encoding': 'chunked' } }),
  ]) {
    assert.equal((await post(incoming)).status, 400);
    assert.equal(incoming.bodyUsed, false);
  }
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('fails closed when missing credentials or an HTTPS WordPress base', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>();
  for (const override of [
    { secret: '' },
    { wpApi: '' },
    { wpApi: 'http://cms.example.com/wp-json' },
    { wpApi: 'https://user:pass@cms.example.com/wp-json' },
    { wpApi: 'https://cms.example.com/not-the-wordpress-api' },
  ]) {
    const post = createPageViewPost({ ...config, ...override, fetchImpl });
    assert.equal((await post(request())).status, 503);
  }
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('hides upstream errors and makes no repeat count attempt', async (t) => {
  for (const status of [200, 302, 401, 403, 500]) {
    const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response('upstream detail', { status }));
    const result = await createPageViewPost({ ...config, fetchImpl })(request());
    assert.equal(result.status, 502);
    assert.equal(await result.text(), '');
    assert.equal(fetchImpl.mock.callCount(), 1);
  }
  const fetchImpl = t.mock.fn<typeof fetch>(async () => { throw new Error('network failure'); });
  const result = await createPageViewPost({ ...config, fetchImpl })(request());
  assert.equal(result.status, 502);
  assert.equal(await result.text(), '');
  assert.equal(fetchImpl.mock.callCount(), 1);
});
