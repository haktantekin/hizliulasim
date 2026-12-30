import assert from 'node:assert/strict';
import test from 'node:test';
import { requestLineFeed, startLineFeed, vehicleUrl } from './line-start.ts';

test('only one real navigation with the same session and line can adopt a request', async (t) => {
  const session = {};
  const url = vehicleUrl('500T');
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  const { signal } = new AbortController();
  startLineFeed(session, '../not-a-line');
  assert.equal(mock.mock.callCount(), 0);
  startLineFeed(session, '500T');
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(mock.mock.calls[0].arguments[1]?.cache, 'no-store');
  await requestLineFeed(url, signal, {});
  await requestLineFeed(vehicleUrl('11SA'), signal, session);
  await requestLineFeed(url, signal, session);
  assert.equal(mock.mock.callCount(), 3);
  await requestLineFeed(url, signal, session);
  assert.equal(mock.mock.callCount(), 4);
});

test('abandoning a navigation cancels its feed and the map owns the replacement', async (t) => {
  const session = {};
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  const controller = new AbortController();
  startLineFeed(session, '500T');
  startLineFeed(session, '11SA');
  assert.equal(mock.mock.calls[0].arguments[1]?.signal?.aborted, true);
  await requestLineFeed(vehicleUrl('11SA'), controller.signal, session);
  assert.equal(mock.mock.calls[1].arguments[1]?.signal?.aborted, false);
  controller.abort();
  assert.equal(mock.mock.calls[1].arguments[1]?.signal?.aborted, true);
  assert.equal(mock.mock.callCount(), 2);
});

test('a map still gets the actual auth error, or retries once after a transport failure', async (t) => {
  const session = {};
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
  const { signal } = new AbortController();
  startLineFeed(session, '500T');
  assert.equal((await requestLineFeed(vehicleUrl('500T'), signal, session)).status, 401);
  assert.equal(mock.mock.callCount(), 1);
  mock.mock.mockImplementationOnce(async () => { throw Error('offline'); });
  startLineFeed(session, '500T');
  assert.equal((await requestLineFeed(vehicleUrl('500T'), signal, session)).status, 401);
  assert.equal(mock.mock.callCount(), 3);
});
