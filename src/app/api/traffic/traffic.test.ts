import test from 'node:test';
import assert from 'node:assert/strict';
import { readTraffic, trafficSnapshot } from './traffic.ts';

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

test('CMS cache retries a refused read and preserves observation time', async () => {
  let reads = 0;
  const result = await trafficSnapshot(async url => {
    assert.equal(new URL(String(url)).hostname, 'cms.hizliulasim.com');
    if (++reads === 1) return new Response(null, { status: 503 });
    return Response.json({ current: 68, at: now / 1000 - 12, history: [] });
  }, now);
  assert.equal(reads, 2);
  assert.equal(result?.index, 68);
  assert.equal(result?.date, new Date(now - 12000).toISOString());
});

test('a gateway cooldown allows direct recovery or one delayed retry, never simultaneous CMS reads', async () => {
  for (const available of [true, false]) {
    let attempts = 0;
    const delays: number[] = [];
    const result = await trafficSnapshot(async url => {
      if (String(url).includes('cms.hizliulasim')) {
        if (++attempts === 1) return new Response(null, { status: 503, headers: { 'retry-after': '6' } });
        return Response.json({ current: 48, at: now / 1000, history: [] });
      }
      if (available && String(url).endsWith('Index')) return new Response('<Result>52</Result>');
      return unavailable();
    }, now, async ms => { delays.push(ms); });
    assert.equal(result?.index, available ? 52 : 48);
    assert.equal(attempts, available ? 1 : 2);
    assert.equal(delays.length, available ? 0 : 1);
    if (!available) assert.ok(delays[0] >= 5800 && delays[0] <= 6150);
  }
});

test('stale CMS data does not suppress direct İBB recovery', async () => {
  const result = await trafficSnapshot(async url => String(url).includes('cms.hizliulasim')
    ? Response.json({ current: 32, at: now / 1000 - 1800, history: [] })
    : new Response(String(url).endsWith('Index') ? '<Result>55</Result>' : hourly), now);
  assert.equal(result?.index, 55);
  assert.equal(result?.history.length, 1);
});

test('CMS cache key rotates once per five-minute observation window', async () => {
  const keys: string[] = [];
  const send: typeof fetch = async url => {
    keys.push(String(url));
    return Response.json({ current: 42, at: now / 1000, history: [] });
  };
  for (const offset of [0, 299999, 300000]) await trafficSnapshot(send, now + offset);
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[1], keys[2]);
});
