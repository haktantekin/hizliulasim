import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnalyticsPost } from '../page-view/handler.ts';

const siteUrl = 'https://hizliulasim.com';
const endpoint = siteUrl + '/api/analytics/activity';
const tab = '5df9dc3a-27b3-4e50-878b-f9d04a4aa19b';
const activity = {
  type: 'activity', tab, seq: 2, path: '/yol-tarifi', source: 'google',
  active: 41, idle: 7, idleFor: 37, scroll: 50,
  events: [{kind: 'link', ago: 7, target: '/otobus-hatlari/500t'}, {kind: 'idle', ago: 1}],
};
const request = (body: unknown, headers: Record<string,string> = {}, url = endpoint) => new Request(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: siteUrl, 'Sec-Fetch-Site': 'same-origin', ...headers },
  body: JSON.stringify(body),
});
const config = { wpApi: 'https://cms.example.com/wp-json/wp/v2/', siteUrl, secret: 'test-secret' };

test('only the strict event payload and service key are forwarded', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response(null, {status: 204}));
  const post = createAnalyticsPost('activity', { ...config, fetchImpl });
  for (const payload of [activity, {type:'choice', map:'accepted', choice:'rejected'}, {type:'forget', tab}]) {
    const response = await post(request(payload, {Cookie:'user=x', Referer:siteUrl+'/?private', 'X-Forwarded-For':'203.0.113.10'}));
    assert.equal(response.status, 204);
    const [url, init] = fetchImpl.mock.calls.at(-1)!.arguments;
    assert.equal(String(url), 'https://cms.example.com/wp-json/hizliulasim/v1/analytics/activity');
    assert.deepEqual(JSON.parse(String(init?.body)), payload);
    assert.deepEqual([...new Headers(init?.headers)], [['content-type','application/json'], ['x-hizliulasim-analytics-key','test-secret']]);
    assert.equal(init?.redirect,'error');
    assert.equal(init?.credentials,'omit');
  }
});

test('rejects private paths, unknown fields, malformed batches and linked preferences', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>();
  const post = createAnalyticsPost('activity', { ...config, fetchImpl });
  const bad = [
    { path: '/canli-yolculuk' }, { path: '/yol-tarifi?o=41,29' }, { path:'/u/john' },
    { events: [{kind:'link', ago:1, target:'/profil'}] }, {events:[{kind:'external',ago:0,target:'/'}]},
    { events:[{kind:'link',ago:1,target:'/?private'}] }, {events:[{kind:'link',ago:0, text:'x'}]},
    { events: Array(13).fill({kind:'view',ago:1}) }, {events:[{kind:'secret',ago:0}]},
    {source:'full-referrer'}, {active:-1}, {seq:0}, {scroll:101}, {idleFor:1.1}, {tab:'not-a-uuid'},
    {form:'sensitive'}, {text:'x'.repeat(6500)},
  ];
  for (const changes of bad) assert.equal((await post(request({...activity,...changes}))).status,400);
  assert.equal((await post(request({type:'choice', choice:'accepted', map:'accepted', tab}))).status,400);
  assert.equal((await post(request(activity, {}, endpoint+'?x=1'))).status,400);
  assert.equal((await post(request(activity, {'Content-Type':'text/plain'}))).status,400);
  assert.equal((await post(request(activity, {Origin:'https://example.org'}))).status,403);
  assert.equal(fetchImpl.mock.callCount(),0);
});

test('does not expose upstream errors or retry', async t => {
  const fetchImpl = t.mock.fn<typeof fetch>(async () => new Response('private', {status:500}));
  const response = await createAnalyticsPost('activity', {...config,fetchImpl})(request(activity));
  assert.equal(response.status,502);
  assert.equal(await response.text(),'');
  assert.equal(fetchImpl.mock.callCount(),1);
});
