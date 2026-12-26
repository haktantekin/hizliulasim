import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { validVenueData, venueMapPoints } from '../../../lib/workplaces.ts';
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

  const fresh = { version: 1, items: snapshot.items.slice(0, 2), updatedAt: new Date(clock).toISOString() };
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
