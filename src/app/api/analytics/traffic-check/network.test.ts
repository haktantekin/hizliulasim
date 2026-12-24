import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressKey } from './ip.mjs';
import { analyticsNetwork } from './network.ts';
import { createAnalyticsPost } from '../page-view/handler.ts';

const siteUrl = 'https://example.org';
const secret = 'test-key';
const tab = 'c9db6739-c308-4d52-bd08-0dd6c6d8500c';
const network = 'X-Hizliulasim-Analytics-Network';
const events = 'X-Hizliulasim-Analytics-Events';
const ip = 'x-vercel-forwarded-for';
const signal = (address: string, hour = 0) => analyticsNetwork(new Headers({ [ip]: address }), secret, hour * 3600000);

test('normalizes IPv6 and mapped IPv4 without accepting forwarding chains or client headers', () => {
  assert.equal(addressKey('::1'), '0'.repeat(31) + '1');
  assert.equal(addressKey('2001:db8::1'), addressKey('2001:0DB8:0:0:0:0:0:1'));
  assert.equal(addressKey('2001:db8:1:2:3:4:5:6'), '20010db8000100020003000400050006');
  assert.equal(addressKey('::ffff:34.1.2.1'), addressKey('34.1.2.1'));
  for (const address of ['', '192.0.2.3', '2001:db8::1', '34.1.2.1, 1.1.1.1', '34.1.2.1:80', 'fe80::5%lo', 'not-an-ip']) {
    assert.equal(signal(address), 'ordinary');
  }
  assert.equal(analyticsNetwork(new Headers({ 'x-forwarded-for': '34.1.2.1', [network]: 'hosting-forged' }), secret), 'ordinary');
});

test('provider addresses produce short-lived server-only codes independent of geography', () => {
  const aws = '3.5.140.1';
  for (const address of [aws, '34.1.2.1', '5.101.96.10', '47.89.101.1', '2600:1f18::1']) {
    assert.match(signal(address), /^hosting-[0-9a-f]{32}$/, address);
  }
  assert.equal(signal(aws), signal('::ffff:' + aws));
  assert.notEqual(signal(aws), signal(aws, 1));
  assert.notEqual(signal(aws), signal('3.5.140.2'));
  assert.notEqual(signal(aws), analyticsNetwork(new Headers({ [ip]: aws }), 'different-key', 0));
});

test('only trusted page views pass network evidence, never raw IP or browser identity', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204, headers: { [events]: 'omit' } }));
  const invoke = async (event: 'presence' | 'page-view', trusted: boolean, userAgent: string, country = 'TR') => {
    const handler = createAnalyticsPost(event, { siteUrl, wpApi: siteUrl + '/wp-json', secret, vercelRuntime: trusted, observeTraffic: true, fetchImpl });
    return handler(new Request(siteUrl + '/api/analytics/' + event, { method: 'POST', headers: {
      Origin: siteUrl, [ip]: '34.1.2.1', [network]: 'hosting-forged', 'X-Hizliulasim-Analytics-Tab': tab,
      'X-Hizliulasim-Analytics-Path': '/otobus-duraklari/aksaray-105162', 'User-Agent': userAgent, 'x-vercel-ip-country': country,
    } }));
  };
  for (const agent of ['Googlebot/2.1', 'YandexBot/3.0']) assert.equal((await invoke('page-view', true, agent)).status, 204);
  assert.equal(fetchImpl.mock.callCount(), 0);
  for (const country of ['CA', 'TR', 'JP']) {
    const response = await invoke('page-view', true, 'Mozilla/5.0', country);
    assert.equal(response.headers.get(events), 'omit');
    assert.ok(!response.headers.has('X-Hizliulasim-Analytics-Check'));
    assert.ok(!response.headers.has(network));
    const headers = new Headers(fetchImpl.mock.calls.at(-1)?.arguments[1]?.headers);
    assert.equal(headers.get(network), signal('34.1.2.1', Math.floor(Date.now() / 3600000)));
    assert.ok(!JSON.stringify([...headers]).includes('34.1.2.1'));
  }
  for (const [event, trusted] of [['presence', true], ['page-view', false]] as const) {
    await invoke(event, trusted, 'Mozilla/5.0');
    assert.ok(!new Headers(fetchImpl.mock.calls.at(-1)?.arguments[1]?.headers).has(network));
  }
});

test('HK, SG and US only forward an opaque session and their own country for the country log', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const headers = { Origin: siteUrl, [ip]: '34.1.2.1',
    'X-Hizliulasim-Analytics-Tab': tab, 'X-Hizliulasim-Analytics-Path': '/otobus-duraklari/aksaray-105162',
    'X-Hizliulasim-Analytics-Source': 'google', 'X-Hizliulasim-Analytics-Sequence': '1' };
  for (const country of ['HK', 'SG', 'US']) {
    fetchImpl.mock.resetCalls();
    for (const event of ['page-view', 'presence', 'activity', 'aggregate', 'guide-map-click'] as const) {
      const post = createAnalyticsPost(event, { siteUrl, wpApi: siteUrl + '/wp-json', secret, vercelRuntime: true,
        observeTraffic: true, fetchImpl });
      const response = await post(new Request(siteUrl + '/api/analytics/' + event, {
        method: 'POST', headers: { ...headers, 'x-vercel-ip-country': country },
      }));
      assert.equal(response.status, 204);
      assert.equal(response.headers.get(events), 'omit');
      assert.ok(!response.headers.has('X-Hizliulasim-Analytics-Check'));
    }
    assert.equal(fetchImpl.mock.callCount(), 1);
    assert.deepEqual(Object.fromEntries(new Headers(fetchImpl.mock.calls[0].arguments[1]?.headers)),
      { 'x-hizliulasim-analytics-tab': tab, 'x-hizliulasim-analytics-country': country, 'x-hizliulasim-analytics-key': secret });
  }
});
