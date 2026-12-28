import assert from 'node:assert/strict';
import test from 'node:test';
import { cmsPost, gatewayRetryMs } from './cms-post.ts';

const url = new URL('https://cms.example.com/wp-json/test');
const init = { method: 'POST' as const, body: 'example', signal: new AbortController().signal };
const pause = async () => {};
const rejected = (extra: Record<string, string> = {}) => new Response('unavailable', {
  status: 503, headers: { server: 'gws', 'content-type': 'text/html; charset=UTF-8', ...extra },
});

test('one logical write after explicit hosting gateway refusal', async t => {
  const fn = t.mock.fn<typeof fetch>(async () => rejected());
  fn.mock.mockImplementationOnce(async () => rejected());
  fn.mock.mockImplementationOnce(async () => new Response(null, {status: 204}), 1);
  assert.equal((await cmsPost(url, init, 'analytics', fn, pause)).status, 204);
  assert.equal(fn.mock.callCount(), 2);
  assert.equal(fn.mock.calls[0].arguments[1]?.body, fn.mock.calls[1].arguments[1]?.body);
});

test('respect the six-second CMS cooldown for a gateway refusal without repeating accepted writes', async t => {
  for (const operation of ['analytics', 'queue', 'alerts'] as const) {
    const send = t.mock.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    send.mock.mockImplementationOnce(async () => rejected({ 'retry-after': '6' }));
    const waits: number[] = [];
    const response = await cmsPost(url, init, operation, send, async ms => { waits.push(ms); });
    assert.equal(response.status, 204);
    assert.equal(waits.length, 1);
    assert.ok(waits[0] >= 6000 && waits[0] < 6200);
    assert.equal(send.mock.callCount(), 2);
  }
  assert.equal(gatewayRetryMs('Mon, 28 Dec 2026 12:20:06 GMT', Date.parse('2026-12-28T12:20:00Z')), 6000);
  assert.equal(gatewayRetryMs('bad-date'), null);
});

test('no replay of ambiguous analytics responses or long Retry-After', async t => {
  for (const response of [
    new Response(null, { status: 500 }), new Response(null, { status: 502 }),
    rejected({ 'content-type': 'application/json' }), rejected({ server: 'other' }),
    rejected({ 'retry-after': '60' }), rejected({ 'x-robots-tag': 'noindex' }),
  ]) {
    const send = t.mock.fn<typeof fetch>(async () => response);
    assert.equal(await cmsPost(url, init, 'analytics', send, pause), response);
    assert.equal(send.mock.callCount(), 1);
  }
  for (const code of ['ECONNRESET', 'UND_ERR_SOCKET', 'ETIMEDOUT']) {
    const send = t.mock.fn<typeof fetch>(async () => { throw new Error('fetch failed', { cause: { code } }); });
    await assert.rejects(cmsPost(url, init, 'analytics', send, pause));
    assert.equal(send.mock.callCount(), 1);
  }
});

test('bounded connection retries and shared abort deadline', async t => {
  const send = t.mock.fn<typeof fetch>(async () => { throw new Error('connect', { cause: { code: 'ECONNREFUSED' } }); });
  await assert.rejects(cmsPost(url, init, 'analytics', send, pause));
  assert.equal(send.mock.callCount(), 3);
  const abort = new AbortController();
  const busy = t.mock.fn<typeof fetch>(async () => rejected());
  await assert.rejects(cmsPost(url, { ...init, signal: abort.signal }, 'queue', busy, async () => abort.abort()));
  assert.equal(busy.mock.callCount(), 1);
});

test('leased queue recovers from 503, never resubmits a push', async t => {
  let attempt = 0;
  const send = t.mock.fn<typeof fetch>(async () => ++attempt < 4
    ? new Response(null, { status: 503 }) : Response.json({ jobs: [] }));
  assert.equal((await cmsPost(url, init, 'queue', send, pause)).status, 200);
  assert.equal(send.mock.callCount(), 4);
});

test('pre-write TLS failure is retried before dispatching the body', async () => {
  let calls = 0;
  let sent = 0;
  const result = await cmsPost(url, init, 'analytics', async () => {
    if (++calls === 1) throw new Error('not sent', { cause: { code: 'CMS_BEFORE_WRITE' } });
    sent++;
    return new Response(null, {status: 204});
  }, pause);
  assert.equal(result.status, 204);
  assert.equal(sent, 1);
  assert.equal(calls, 2);
});
