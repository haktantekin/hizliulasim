import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createGaziantepSnapshotReader } from './gaziantepSnapshot.ts';
import { getBundledGaziantepLine } from './gaziantepFallback.ts';
import { loadSitemapGroups } from './sitemapData.ts';

function fixture() {
  const files = new Map<string, Buffer>();
  const reader = createGaziantepSnapshotReader(async (file) => {
    const bytes = files.get(file);
    assert.ok(bytes, file);
    return bytes;
  });
  function write(path: string, data: unknown) {
    const bytes = Buffer.from(JSON.stringify(data));
    files.set(path, bytes);
    return createHash('sha256').update(bytes).digest('hex');
  }
  function publish(slot: 'current' | 'previous', code: string, badTime = false) {
    const original = getBundledGaziantepLine('Gr01')!;
    const { name, origin, destination, mode } = original;
    const line = { code, name, origin, destination, mode };
    const directions = original.directions;
    if (badTime) directions[0].week[0] = ['10:90'];
    const key = code.toUpperCase();
    const version = 'gaziantep-' + (slot === 'current' ? '1' : '2').repeat(32);
    const base = 'versions/' + version + '/';
    const directorySha256 = write(base + 'directory.json', [line]);
    const file = base + 'lines/' + key + '.json';
    const lineSha256 = { [key]: write(file, { ...line, directions }) };
    const manifestSha256 = write(base + 'manifest.json', {
      version,
      schemaVersion: 1,
      directorySha256,
      lineSha256,
      sourceUpdatedAt: slot === 'current' ? '2026-11-30T12:10:00+00:00' : '2026-08-20T06:41:09+00:00',
    });
    write(slot + '.json', { version, manifestSha256 });
    return file;
  }
  return { files, reader, publish };
}

test('Gaziantep reads new routes, preserves display case and omits retired routes from the sitemap', async () => {
  const { reader, publish } = fixture();
  publish('previous', 'Gr01');
  publish('current', 'Gr02-1');
  assert.equal((await reader.line('GR02-1'))?.code, 'Gr02-1');
  assert.equal(await reader.line('GR01'), null);
  assert.equal(await reader.line('../GR02-1'), null);
  const groups = await loadSitemapGroups({
    fetchImpl: async (input) => Response.json(String(input).endsWith('sitemap-feed') ? { items: [] } : []),
    getBusCodes: async () => [],
    getGaziantepBusCodes: async () => (await reader.directory()).lines.map((l) => l.code),
  });
  const urls = groups.find((g) => g.name === 'otobus-hatlari')!.entries.map((e) => new URL(e.url).pathname);
  assert.deepEqual(
    urls.filter((path) => path.includes('/gaziantep/')),
    ['/otobus-hatlari/gaziantep/gr02-1'],
  );
});

test('Gaziantep checks route bytes and weekly times before returning schedules', async () => {
  const { reader, publish, files } = fixture();
  const previous = publish('previous', 'Gr01');
  const current = publish('current', 'Gr01');
  assert.equal((await reader.line('GR01'))?.sourceUpdatedAt, '2026-11-30T12:10:00+00:00');
  files.set(current, Buffer.from('{}'));
  assert.equal((await reader.line('GR01'))?.sourceUpdatedAt, '2026-08-20T06:41:09+00:00');
  publish('current', 'Gr01', true);
  assert.equal((await reader.line('GR01'))?.sourceUpdatedAt, '2026-08-20T06:41:09+00:00');
  files.delete(previous);
  await assert.rejects(reader.line('GR01'), AggregateError);
  files.delete('current.json');
  assert.equal((await reader.directory()).sourceUpdatedAt, '2026-08-20T06:41:09+00:00');
});
