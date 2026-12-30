import { createBotRelay } from '../bot/handler.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnalyticsPost, createPageViewPost } from './handler.ts';
import { analyticsSourceHeader, classifyAnalyticsSource } from './source.ts';
import { createBotReporter } from '../bot-traffic.ts';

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
  observeTraffic: false,
};

test('private Cloudflare origin preserves excluded countries and crawler reports without requesting BotID', async t => {
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  delete process.env.VERCEL;
  process.env.HU_EDGE_PROVIDER = 'cloudflare-tunnel';
  const records: Headers[] = [];
  const deps = {
    siteUrl, wpApi: config.wpApi, secret: config.secret,
    fetchImpl: async (_input: RequestInfo | URL, init?: RequestInit) => {
      records.push(new Headers(init?.headers));
      return new Response(null, { status: 204 });
    },
  };
  const post = createPageViewPost(deps);
  const headers = {
    Origin: siteUrl, [tabHeader]: tabId, [pathHeader]: '/otobus-hatlari/89m',
    'x-vercel-ip-country': 'US', 'x-vercel-forwarded-for': '66.249.66.1',
    'cf-connecting-ip': '192.0.2.50', 'cf-ipcountry': 'TR',
  };
  const normal = await post(request({ headers }));
  assert.equal(normal.status, 204);
  assert.equal(normal.headers.get('X-Hizliulasim-Analytics-Check'), null);
  assert.equal(records[0].get('X-Hizliulasim-Analytics-Country'), 'TR');
  assert.equal(records[0].get(pathHeader), headers[pathHeader]);
  assert.equal(records[0].has('cf-connecting-ip'), false);
  for (const country of ['HK', 'SG', 'US']) {
    const response = await post(request({ headers: { ...headers, 'cf-ipcountry': country } }));
    assert.equal(response.headers.get('X-Hizliulasim-Analytics-Events'), 'omit');
    assert.equal(records.at(-1)?.get('X-Hizliulasim-Analytics-Country'), country);
    assert.equal(records.at(-1)?.has(pathHeader), false);
  }
  const google = { ...headers, 'cf-connecting-ip': '66.249.66.1' };
  await post(request({ headers: google }));
  assert.equal(records.length, 4);
  await createBotReporter(deps)(new Request(siteUrl, { headers: google }), '/otobus-hatlari/89m');
  assert.equal(records[4].get('X-Hizliulasim-Analytics-Bot'), 'google');
  process.env.VERCEL = '1';
  await post(request({ headers }));
  assert.equal(records.length, 5);
});

function request({ url = route, body, headers }: { url?: string; body?: string; headers?: HeadersInit } = {}) {
  return new Request(url, {
    method: 'POST',
    headers: headers ?? { Origin: siteUrl, 'Sec-Fetch-Site': 'same-origin' },
    body,
  });
}

test('only trusted Turkish page views relay a validated province code', async t => {
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  delete process.env.VERCEL;
  delete process.env.HU_EDGE_PROVIDER;
  const outgoing: Headers[] = [];
  const deps = {
    siteUrl, wpApi: config.wpApi, secret: config.secret,
    fetchImpl: async (_input: RequestInfo | URL, init?: RequestInit) => {
      outgoing.push(new Headers(init?.headers));
      return new Response(null, { status: 204 });
    },
  };
  const key = 'X-Hizliulasim-Analytics-Province';
  const input = {
    Origin: siteUrl, [tabHeader]: tabId, [key]: '77',
    'cf-ipcountry': 'TR', 'x-hu-tr-province': '06', 'cf-ipcity': 'Ankara', 'cf-region-code': '22',
    'x-vercel-ip-country': 'TR', 'x-vercel-ip-country-region': '34', 'cf-iplatitude': '39',
  };
  async function sent(headers: HeadersInit, event: 'page-view' | 'presence' = 'page-view', url = route) {
    const before = outgoing.length;
    assert.equal((await createAnalyticsPost(event, deps)(request({ headers, url }))).status, 204);
    assert.equal(outgoing.length, before + 1);
    const output = outgoing.at(-1)!;
    for (const header of ['cf-ipcity', 'cf-iplatitude', 'cf-region-code', 'x-hu-tr-province', 'x-vercel-ip-country-region']) {
      assert.equal(output.has(header), false);
    }
    return output.get(key);
  }
  assert.equal(await sent(input), null);
  process.env.HU_EDGE_PROVIDER = 'cloudflare-tunnel';
  assert.equal(await sent(input), '06');
  assert.equal(await sent(input, 'presence'), null);
  assert.equal(await sent(input, 'page-view', siteUrl + '/other'), null);
  const withoutSession = new Headers(input);
  withoutSession.delete(tabHeader);
  assert.equal(await sent(withoutSession), null);
  for (const region of ['', '00', '82', '999', '34, 06', 'Ankara', 'US-34', '0']) {
    assert.equal(await sent({ ...input, 'x-hu-tr-province': region }), null);
  }
  for (const country of ['DE', 'HK', 'US', 'SG', '']) {
    assert.equal(await sent({ ...input, 'cf-ipcountry': country }), null);
  }
  assert.equal(await sent({ ...input, 'x-hu-tr-province': 'TR-81' }), '81');
  assert.equal(await sent({ ...input, 'x-hu-tr-province': '1' }), '01');
  process.env.VERCEL = '1';
  assert.equal(await sent(input), '34');
  assert.equal(await sent({ ...input, 'x-vercel-ip-country': 'DE' }), null);
});

test('reports the platform on views only, without forwarding raw client metadata', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createPageViewPost({ ...config, fetchImpl });
  const key = 'X-Hizliulasim-Analytics-Platform';
  const webView = 'Mozilla/5.0 (Linux; Android 14; wv) Mobile Safari/537.36';
  const examples: [string, Record<string, string>, string][] = [
    ['Mozilla/5.0 (Windows NT 10.0)', {}, 'web'],
    ['Mozilla/5.0 (X11; Linux x86_64)', { 'Sec-CH-UA-Mobile': '?1' }, 'mobile'],
    ['Mozilla/5.0 (Linux; Android 14) Chrome/125', {}, 'mobile'],
    ['Mozilla/5.0 (iPhone) Mobile Safari', { 'X-Hizliulasim-Native': 'ios' }, 'mobile'],
    ['Mozilla/5.0 (iPad) AppleWebKit', {}, 'mobile'],
    [webView, { 'X-Requested-With': 'some.other.app' }, 'unknown'],
    [webView, { 'X-Requested-With': 'com.hizliulasim.app' }, 'android'],
    [webView + ' HizliUlasimAndroid/1', {}, 'android'],
    ['HizliUlasim/1 CFNetwork', { 'X-Hizliulasim-Native': 'ios' }, 'ios'],
    ['Unrecognized', {}, 'unknown'],
  ];
  for (const [ua, extra, expected] of examples) {
    const headers = { Origin: siteUrl, [tabHeader]: tabId, [key]: 'fake', 'User-Agent': ua, ...extra };
    assert.equal((await post(request({ headers }))).status, 204);
    const sent = new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers);
    assert.deepEqual([...sent.keys()], [
      'x-hizliulasim-analytics-key', key.toLowerCase(), tabHeader.toLowerCase(),
    ]);
    assert.equal(sent.get(key), expected);
  }
  const headers = { Origin: siteUrl, [tabHeader]: tabId, 'User-Agent': webView + ' HizliUlasimAndroid/1' };
  await createAnalyticsPost('presence', { ...config, fetchImpl })(request({ headers }));
  assert.equal(new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers).has(key), false);
  assert.equal((await post(request({ headers: { ...headers, Origin: 'https://example.org' } }))).status, 403);
});

test('offers a Basic check only for recorded public page views with a session', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const headers = { Origin: siteUrl, [tabHeader]: tabId, [pathHeader]: '/otobus-hatlari/89m' };
  const marker = 'X-Hizliulasim-Analytics-Check';
  const enabled = { ...config, fetchImpl, observeTraffic: true };
  const post = createPageViewPost(enabled);
  const result = await post(request({ headers }));
  assert.equal(result.status, 204);
  assert.equal(result.headers.get(marker), 'basic');
  assert.equal(fetchImpl.mock.callCount(), 1);
  const ineligible: HeadersInit[] = [
    { ...headers, 'User-Agent': 'Googlebot/2.1' },
    { ...headers, [pathHeader]: '/canli-yolculuk' },
    { Origin: siteUrl, [tabHeader]: tabId },
    { Origin: siteUrl, [pathHeader]: '/' },
  ];
  for (const input of ineligible) assert.equal((await post(request({ headers: input }))).headers.has(marker), false);
  assert.equal((await createAnalyticsPost('presence', enabled)(request({ headers }))).headers.has(marker), false);
  assert.equal((await createPageViewPost({ ...config, fetchImpl })(request({ headers }))).headers.has(marker), false);
  fetchImpl.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  assert.equal((await post(request({ headers }))).headers.has(marker), false);
});

test('a crawl is a separate request without an identity, not a page view, presence or interaction', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const report = createBotReporter({ ...config, fetchImpl });
  const headers = {
    Origin: siteUrl, 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    [tabHeader]: tabId, [pathHeader]: '/yol-tarifi', [analyticsSourceHeader]: 'google',
    'X-Hizliulasim-Analytics-Bot': 'openai', 'X-Forwarded-For': '192.0.2.10', Cookie: 'private=test',
  };
  const doc = new Request(siteUrl + '/otobus-hatlari/89M?private=1', { headers });
  await report(doc, '/otobus-hatlari/89M');
  for (const event of ['page-view', 'presence', 'activity', 'aggregate', 'guide-map-click'] as const) {
    const post = createAnalyticsPost(event, { ...config, fetchImpl });
    assert.equal((await post(request({ headers }))).status, 204);
    assert.equal((await post(request({ headers: { ...headers, Origin: 'https://elsewhere.example' } }))).status, 403);
  }
  assert.equal(fetchImpl.mock.callCount(), 1);
  const [url, init] = fetchImpl.mock.calls[0].arguments;
  assert.equal(String(url), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/bot');
  assert.equal(init?.method, 'POST');
  assert.equal(init?.body, undefined);
  assert.equal(init?.redirect, 'error');
  assert.equal(init?.referrerPolicy, 'no-referrer');
  assert.deepEqual([...new Headers(init?.headers)], [
    ['x-hizliulasim-analytics-bot', 'googlebot'],
    ['x-hizliulasim-analytics-key', config.secret],
    ['x-hizliulasim-analytics-path', '/otobus-hatlari/89m'],
  ]);
});

test('a Google crawler with a browser UA writes just the document to the bot report, never a live session', async t => {
  const path = '/otobus-hatlari/gaziantep/t3';
  for (const address of ['66.249.66.1', '::ffff:66.249.66.1', '2001:4860:4801:10::1', '66.249.90.77']) {
    const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const deps = { ...config, vercelRuntime: true, observeTraffic: true, fetchImpl };
    const headers = {
      Origin: siteUrl, 'User-Agent': 'Mozilla/5.0 Chrome/130.0 Safari/537.36', 'x-vercel-forwarded-for': address,
      'x-vercel-ip-country': 'US', [tabHeader]: tabId, [pathHeader]: path, [analyticsSourceHeader]: 'google',
    };
    const report = createBotReporter(deps);
    await report(new Request(siteUrl + path, { headers }), path);
    assert.equal(report(new Request(siteUrl + path, { headers: { ...headers, RSC: '1' } }), path), null);
    for (const event of ['page-view', 'presence', 'activity', 'aggregate', 'guide-map-click'] as const) {
      const response = await createAnalyticsPost(event, deps)(request({ headers }));
      assert.equal(response.status, 204);
      assert.equal(response.headers.get('X-Hizliulasim-Analytics-Events'), 'omit', address);
      assert.equal(response.headers.has('X-Hizliulasim-Analytics-Check'), false);
    }
    assert.equal(fetchImpl.mock.callCount(), 1);
    const [url, init] = fetchImpl.mock.calls[0].arguments;
    assert.equal(String(url), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/bot');
    assert.deepEqual(Object.fromEntries(new Headers(init?.headers)), {
      'x-hizliulasim-analytics-bot': 'google', 'x-hizliulasim-analytics-key': config.secret,
      'x-hizliulasim-analytics-path': path,
    });
  }
});

test('country, Google referrals, Google Cloud and untrusted forwarded addresses cannot hide a visitor', async t => {
  for (const [vercelRuntime, ip] of [
    [false, '66.249.66.1'], [true, '66.249.66.1, 192.0.2.1'], [true, '34.1.2.1'],
    [true, '8.8.8.8'], [true, '2001:4860:4860::8888'], [true, ''], [true, '192.0.2.1'],
  ] as const) {
    const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const deps = { ...config, vercelRuntime, fetchImpl };
    const path = '/otobus-hatlari/gaziantep/t3';
    const headers = {
      Origin: siteUrl, 'User-Agent': 'Mozilla/5.0 GSA/300.1', 'x-vercel-forwarded-for': ip,
      'x-forwarded-for': '66.249.66.1', 'x-vercel-ip-country': 'GB', [analyticsSourceHeader]: 'google',
      [tabHeader]: tabId, [pathHeader]: path,
    };
    assert.equal(createBotReporter(deps)(new Request(siteUrl + path, { headers }), path), null);
    for (const event of ['page-view', 'presence'] as const) {
      const response = await createAnalyticsPost(event, deps)(request({ headers }));
      assert.equal(response.status, 204);
      assert.equal(response.headers.has('X-Hizliulasim-Analytics-Events'), false);
    }
    assert.equal(fetchImpl.mock.callCount(), 2);
    assert.equal(new Headers(fetchImpl.mock.calls[0].arguments[1]?.headers).get(analyticsSourceHeader), 'google');
  }
});

test('a person opening a Google result still counts as a visitor and cannot inject a bot classification', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const headers = {
    Origin: siteUrl, 'User-Agent': 'Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile Safari/537.36 GSA/300.1',
    [tabHeader]: tabId, [analyticsSourceHeader]: 'google', 'X-Hizliulasim-Analytics-Bot': 'googlebot',
  };
  assert.equal(createBotReporter({ ...config, fetchImpl })(new Request(siteUrl, { headers }), '/'), null);
  await createPageViewPost({ ...config, fetchImpl })(request({ headers }));
  assert.equal(fetchImpl.mock.callCount(), 1);
  const [url, init] = fetchImpl.mock.calls[0].arguments;
  assert.equal(String(url), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/page-view');
  assert.equal(new Headers(init?.headers).get(analyticsSourceHeader), 'google');
  assert.equal(new Headers(init?.headers).has('X-Hizliulasim-Analytics-Bot'), false);
});

test('only public document GETs can produce bot requests and CMS failures stay isolated', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => { throw new Error('unavailable'); });
  const report = createBotReporter({ ...config, fetchImpl });
  const make = (extra: Record<string, string> = {}, method = 'GET', suffix = '') =>
    new Request(siteUrl + '/' + suffix, { method, headers: { 'User-Agent': 'GPTBot/1.2', ...extra } });
  for (const path of ['/profil', '/api/analytics/page-view', '/yolculuk-paylasimi', '/robots.txt', '/icon.svg']) {
    assert.equal(report(make(), path), null);
  }
  for (const req of [
    make({}, 'HEAD'), make({}, 'POST'), make({}, 'GET', '?_rsc=123'), make({ RSC: '1' }),
    make({ 'Sec-Fetch-Dest': 'image' }), make({ 'Sec-Purpose': 'prefetch;prerender' }),
    make({ 'Next-Router-Prefetch': '1' }), make({ Accept: 'application/json' }),
  ]) assert.equal(report(req, '/'), null);
  assert.equal(createBotReporter({ ...config, secret: '', fetchImpl })(make(), '/'), null);
  assert.equal(fetchImpl.mock.callCount(), 0);
  await report(make({ Accept: 'text/html' }), '/');
  assert.equal(fetchImpl.mock.callCount(), 1);
  assert.equal(new Headers(fetchImpl.mock.calls[0].arguments[1]?.headers).get('X-Hizliulasim-Analytics-Bot'), 'openai');
  assert.equal(new Headers(fetchImpl.mock.calls[0].arguments[1]?.headers).get('X-Hizliulasim-Analytics-Agent'), 'gptbot');
});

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
    ['', 'https://gemini.google.com/app/xyz', 'gemini'],
    ['', 'https://www.perplexity.ai/search/abc', 'perplexity'],
    ['', 'https://claude.ai/chat/abc', 'claude'],
    ['', 'https://claude.ai.example.org/', 'other'],
    ['', 'https://notperplexity.ai/', 'other'],
    ['', 'https://gemini.google.com.example.org/', 'other'],
    ['?utm_source=Claude', 'https://google.com/', 'claude'],
    ['?utm_source=perplexity.ai', '', 'perplexity'],
    ['?utm_source=gemini', '', 'gemini'],
    ['', 'android-app://com.anthropic.claude/', 'claude'],
    ['', 'android-app://com.google.android.apps.bard/', 'gemini'],
    ['', 'android-app://ai.perplexity.app.android/', 'perplexity'],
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
    for (const source of ['google', 'openai', 'claude', 'gemini', 'perplexity', 'bing', 'other', 'unattributed', 'Google', 'chatgpt.com', 'openai,bing']) {
      const response = await post(request({ url, headers: {
        Origin: siteUrl, [tabHeader]: tabId, [analyticsSourceHeader]: source,
        Referer: 'https://example.com/private?utm_source=secret', 'X-Campaign-Source': 'secret',
      } }));
      assert.equal(response.status, 204);
      const headers = new Headers(fetchImpl.mock.calls.at(-1)!.arguments[1]?.headers);
      assert.equal(headers.get('X-Hizliulasim-Analytics-AI-Source') ?? headers.get(analyticsSourceHeader), ['Google', 'chatgpt.com', 'openai,bing'].includes(source) ? null : source);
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

test('production proxy routes signed bot events to Frankfurt without forwarding user headers or secrets', async t => {
  const proxy = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const send = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const report = createBotReporter({ ...config, relay: true, fetchImpl: proxy });
  const path = '/otobus-hatlari/89m';
  await report(new Request('https://untrusted.example' + path + '?private', {
    headers: { 'User-Agent': 'Googlebot/2.1', Cookie: 'private', Authorization: 'secret', 'X-HU-Bot': 'other' },
  }), path);
  assert.equal(proxy.mock.callCount(), 1);
  const [url, init] = proxy.mock.calls[0].arguments;
  assert.equal(String(url), 'https://hizliulasim.com/api/analytics/bot');
  const headers = new Headers(init?.headers);
  assert.deepEqual([...headers.keys()], ['x-hu-bot', 'x-hu-path', 'x-hu-proof', 'x-hu-time']);
  assert.equal(headers.get('x-hu-bot'), 'googlebot');
  assert.equal(headers.get('x-hu-path'), path);
  const post = createBotRelay({ ...config, send });
  const submit = () => new Request(String(url), { method: 'POST', headers });
  assert.equal((await post(submit())).status, 204);
  assert.equal(String(send.mock.calls[0].arguments[0]), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/bot');
  assert.equal((await createBotRelay({ ...config, send, now: () => Date.now() + 61000 })(submit())).status, 403);
  headers.set('x-hu-path', '/');
  assert.equal((await post(submit())).status, 403);
  assert.equal(send.mock.callCount(), 1);
});
