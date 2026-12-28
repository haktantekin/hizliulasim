import test from 'node:test';
import assert from 'node:assert/strict';
import { readTraffic } from './traffic.ts';

const now = Date.parse('2026-12-28T11:45:00Z');
const hourly = '<ResponseTrafficIndexHistory><TrafficIndex>54</TrafficIndex><TrafficIndexDate>2026-12-28T14:00:00</TrafficIndexDate></ResponseTrafficIndexHistory>';
const unavailable = () => { throw new Error('timeout'); };
test('live index survives unavailable historical service', async () => {
  const data = await readTraffic(async u => String(u).endsWith('Index')
    ? new Response('<Result>58</Result>') : unavailable(), now);
  assert.equal(data?.index, 58);
  assert.equal(data?.source, 'current');
  assert.deepEqual(data?.history, []);
});
test('recent history used when the current value times out', async () => {
  const data = await readTraffic(async u => String(u).endsWith('Index') ? unavailable() : new Response(hourly), now);
  assert.equal(data?.source, 'hourly');
  assert.equal(data?.index, 54);
  assert.equal(data?.date, '2026-12-28T14:00:00');
});
test('no invented zero on total outage or stale history', async () => {
  for (const body of ['{"Result":null}', '<html>unavailable</html>', '{"Result":102}']) {
    assert.equal(await readTraffic(async u => new Response(String(u).endsWith('Index') ? body : hourly),
      now + 60 * 60_000), null);
  }
  assert.equal(await readTraffic(unavailable, now), null);
});
test('most recent valid JSON observation preferred, no future values', async () => {
  const data = await readTraffic(async u => String(u).endsWith('Index') ? new Response('', { status: 500 }) :
    Response.json([{ TrafficIndex: 12, TrafficIndexDate: '2026-12-28T13:45:00' },
      { TrafficIndex: 34, TrafficIndexDate: '2026-12-28T14:00:00' },
      { TrafficIndex: 99, TrafficIndexDate: '2026-12-28T15:00:00' }]), now);
  assert.equal(data?.index, 34);
});
