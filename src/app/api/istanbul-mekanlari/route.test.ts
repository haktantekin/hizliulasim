import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { validVenueData, venueMapPoints } from '../../../lib/workplaces.ts';
import { GET as ankara } from '../ankara-mekanlari/route.ts';
import { GET as izmir } from '../izmir-mekanlari/route.ts';
import { GET } from './route.ts';

test('The map survives a CMS outage, returns to fresh data and never serves an expired backup', async (t) => {
  const file = await readFile('src/data/istanbul-workplaces.json.gz');
  const snapshot: unknown = JSON.parse(gunzipSync(file).toString('utf8'));
  assert.ok(validVenueData(snapshot));
  const then = Date.parse(snapshot.updatedAt);
  let clock = then + 60_000;
  t.mock.method(Date, 'now', () => clock);
  const upstream = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('CMS offline');
  });
  const backup = await GET();
  assert.equal(backup.status, 200);
  const result = await backup.json();
  assert.equal(result.source, 'backup');
  assert.equal(result.items.length, snapshot.items.length);
  assert.ok(venueMapPoints(result.items, false, true, ['wifi', 'power', 'laptop']).work.length > 0);

  const fresh = { city: 'istanbul', version: 1, items: snapshot.items.slice(0, 2), updatedAt: new Date(clock).toISOString() };
  upstream.mock.mockImplementationOnce(async () => Response.json(fresh));
  assert.deepEqual(await (await GET()).json(), { ...fresh, source: 'cms' });
  upstream.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  assert.deepEqual(await (await GET()).json(), { ...fresh, source: 'backup' });
  upstream.mock.mockImplementationOnce(async () => new Response(null, { status: 403 }));
  assert.equal((await GET()).status, 503);
  clock += 31 * 86400_000;
  const expired = await GET();
  assert.equal(expired.status, 503);
  assert.equal(expired.headers.get('Cache-Control'), 'no-store');
});

test('Fallback snapshots and CMS URLs are isolated by city', async (t) => {
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    requests.push(url.pathname);
    return new Response(null, { status: 503 });
  });
  let clock = 0;
  t.mock.method(Date, 'now', () => clock);
  for (const [city, load] of [['ankara', ankara], ['izmir', izmir]] as const) {
    const snapshot = JSON.parse(gunzipSync(await readFile('src/data/' + city + '-workplaces.json.gz')).toString('utf8'));
    clock = Date.parse(snapshot.updatedAt) + 120_000;
    const data = await (await load()).json();
    assert.ok(requests.at(-1)?.endsWith('/hizliulasim/v1/' + city + '-workplaces'));
    assert.equal(data.source, 'backup');
    assert.ok(validVenueData(data, city));
    assert.deepEqual(data.items, snapshot.items);
    assert.deepEqual(new Set(data.items.map(p => p.kind)), new Set(['coworking', 'cafe', 'library']));
  }
});
