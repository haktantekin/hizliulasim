import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trafficCheckEnabled } from './config.ts';
import { createTrafficCheckPost } from './handler.ts';

const siteUrl = 'https://hizliulasim.com';
const route = siteUrl + '/api/analytics/traffic-check';
const config = { siteUrl, secret: 'test-key', wpApi: 'https://cms.example.com/wp-json/wp/v2/', vercelProduction: true };
const tab = '5df9dc3a-27b3-4e50-878b-f9d04a4aa19b';
const clear = { isHuman: true, isBot: false, isVerifiedBot: false, bypassed: false };
const suspicious = { ...clear, isHuman: false, isBot: true };
const verdictHeader = 'X-Hizliulasim-Analytics-Verdict';

function request(headers: Record<string, string> = {}, body = tab, url = route) {
  return new Request(url, {
    method: 'POST',
    headers: { Origin: siteUrl, 'Sec-Fetch-Site': 'same-origin', 'X-Is-Human': 'test-challenge', ...headers },
    body,
  });
}

async function assertEmpty(response: Response, status = 204) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.has(verdictHeader), false);
  assert.equal(await response.text(), '');
}

test('Google crawler IPs do not create a second BotID record when a renderer runs JavaScript', async t => {
  const checkBotId = t.mock.fn(async () => clear);
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createTrafficCheckPost({ ...config, checkBotId, fetchImpl });
  await assertEmpty(await post(request({ 'x-vercel-forwarded-for': '66.249.66.1', 'User-Agent': 'Mozilla/5.0' })));
  assert.equal(checkBotId.mock.callCount(), 0);
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('country-log visits do not start a bot check or send a verdict', async t => {
  const checkBotId = t.mock.fn(async () => clear);
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createTrafficCheckPost({ ...config, checkBotId, fetchImpl });
  await assertEmpty(await post(request({ 'x-vercel-ip-country': 'HK' })));
  await assertEmpty(await post(request({ 'x-vercel-ip-country': 'SG' })));
  await assertEmpty(await post(request({ 'x-vercel-ip-country': 'US' })));
  assert.equal(checkBotId.mock.callCount(), 0);
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('checks Basic only and forwards one bodyless observation with no client-supplied identity or verdict headers', async (t) => {
  const checkBotId = t.mock.fn(async () => clear);
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const post = createTrafficCheckPost({ ...config, checkBotId, fetchImpl });
  const response = await post(request({
    'X-Hizliulasim-Analytics-Key': 'forged', 'X-Hizliulasim-Analytics-Tab': 'other',
    [verdictHeader]: 'suspicious', 'User-Agent': 'Chrome', 'X-Forwarded-For': '192.0.2.3',
    Cookie: 'x=y', Referer: siteUrl + '/?secret=1', 'X-Hizliulasim-Analytics-Path': '/yol-tarifi',
  }));
  await assertEmpty(response);
  assert.equal(checkBotId.mock.callCount(), 1);
  assert.deepEqual(checkBotId.mock.calls[0].arguments, [{ advancedOptions: { checkLevel: 'basic' } }]);
  assert.equal(fetchImpl.mock.callCount(), 1);
  const [url, init] = fetchImpl.mock.calls[0].arguments;
  assert.equal(String(url), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/traffic-check');
  assert.equal(init?.method, 'POST');
  assert.equal(init?.body, undefined);
  assert.deepEqual(init?.headers, {
    'X-Hizliulasim-Analytics-Key': config.secret, 'X-Hizliulasim-Analytics-Tab': tab, [verdictHeader]: 'clear',
  });
  assert.equal(init?.credentials, 'omit');
  assert.equal(init?.redirect, 'error');
  assert.equal(init?.cache, 'no-store');
  assert.equal(init?.referrerPolicy, 'no-referrer');
  assert.ok(init?.signal instanceof AbortSignal);
});

test('separates verified crawlers, flags only conclusive unverified bots, and treats bypass or ambiguity as unavailable', async (t) => {
  for (const [result, expected] of [
    [suspicious, 'suspicious'],
    [{ ...suspicious, isVerifiedBot: true }, 'verified'],
    [{ ...clear, isVerifiedBot: true }, 'verified'],
    [{ ...suspicious, bypassed: true }, 'unavailable'],
    [{ ...clear, bypassed: true }, 'unavailable'],
    [{ ...suspicious, isHuman: true }, 'unavailable'],
    [{ ...clear, isHuman: false }, 'unavailable'],
  ] as const) {
    const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const post = createTrafficCheckPost({ ...config, checkBotId: async () => result, fetchImpl });
    const response = await post(request({ 'X-Hizliulasim-Analytics-Events': 'omit' }));
    await assertEmpty(response);
    assert.equal(response.headers.get('X-Hizliulasim-Analytics-Events'),
      expected === 'verified' || expected === 'suspicious' ? 'omit' : null);
    assert.equal(fetchImpl.mock.callCount(), 1);
    assert.equal(new Headers(fetchImpl.mock.calls[0].arguments[1]?.headers).get(verdictHeader), expected);
  }
});

test('missing challenge, SDK exceptions and timeouts cannot mark a visitor as a bot', async (t) => {
  const req = request();
  req.headers.delete('x-is-human');
  const noChallenge = t.mock.fn(async () => suspicious);
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  for (const [incoming, checkBotId] of [
    [req, noChallenge],
    [request(), async () => { throw new Error('provider unavailable'); }],
    [request(), () => new Promise<never>(() => {})],
  ] as const) {
    const post = createTrafficCheckPost({ ...config, checkBotId, fetchImpl, verificationTimeoutMs: 5 });
    await assertEmpty(await post(incoming));
  }
  assert.equal(noChallenge.mock.callCount(), 0);
  assert.equal(fetchImpl.mock.callCount(), 3);
  for (const call of fetchImpl.mock.calls) {
    assert.equal(new Headers(call.arguments[1]?.headers).get(verdictHeader), 'unavailable');
  }
});

test('rejects malformed, cross-origin, compressed and oversized reports without checking or writing', async (t) => {
  const checkBotId = t.mock.fn(async () => suspicious);
  const fetchImpl = t.mock.fn<typeof fetch>();
  const post = createTrafficCheckPost({ ...config, checkBotId, fetchImpl });
  for (const req of [request({ Origin: '' }), request({ Origin: 'https://example.org' }), request({ 'Sec-Fetch-Site': 'same-site' })]) {
    await assertEmpty(await post(req), 403);
  }
  for (const req of [
    request({}, tab, route + '?tracking=bad'), request({ 'Content-Encoding': 'gzip' }),
    request({ 'Content-Type': 'application/json' }), request({ 'Content-Length': '90000' }),
    request({}, ''), request({}, tab.toUpperCase()), request({}, tab.replace('-4', '-1')),
    request({ 'Content-Length': '36' }, tab + '\n'), request({}, tab + 'x'.repeat(20000)),
  ]) await assertEmpty(await post(req), 400);
  assert.equal(checkBotId.mock.callCount(), 0);
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('only enables checks in a Vercel production deployment', (t) => {
  const env: Record<string, string | undefined> = process.env;
  const production = { NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'production' };
  for (const key of Object.keys(production)) {
    const before = env[key];
    t.after(() => {
      if (before === undefined) delete env[key];
      else env[key] = before;
    });
  }
  Object.assign(env, production);
  assert.equal(trafficCheckEnabled(), true);
  for (const overrides of [{ NODE_ENV: 'development' }, { VERCEL_ENV: 'preview' }, { VERCEL: '0' }]) {
    Object.assign(env, production, overrides);
    assert.equal(trafficCheckEnabled(), false);
  }
});

test('skips known crawlers, local or preview runtimes and missing or insecure configuration', async (t) => {
  const checkBotId = t.mock.fn(async () => clear);
  const fetchImpl = t.mock.fn<typeof fetch>();
  const deps = { ...config, checkBotId, fetchImpl };
  await assertEmpty(await createTrafficCheckPost(deps)(request({ 'User-Agent': 'Googlebot/2.1' })));
  for (const override of [{ vercelProduction: false }, { secret: '' }, { wpApi: 'http://example.org/wp-json' }]) {
    await assertEmpty(await createTrafficCheckPost({ ...deps, ...override })(request()));
  }
  assert.equal(checkBotId.mock.callCount(), 0);
  assert.equal(fetchImpl.mock.callCount(), 0);
});

test('a failed CMS write does not retry or expose the category and still suppresses bot events', async (t) => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => { throw new Error('CMS error'); });
  const post = createTrafficCheckPost({ ...config, checkBotId: async () => suspicious, fetchImpl });
  const response = await post(request({}, tab, 'http://internal.example.org/api/analytics/traffic-check'));
  await assertEmpty(response);
  assert.equal(response.headers.get('X-Hizliulasim-Analytics-Events'), 'omit');
  assert.equal(fetchImpl.mock.callCount(), 1);
});
