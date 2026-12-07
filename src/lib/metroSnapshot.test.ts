import assert from 'node:assert/strict';
import test from 'node:test';
import { readMetroSnapshot } from './metroSnapshot.ts';
import { buildSitemapGroups } from './sitemapEngine.ts';

const base = 'https://cms.example/metro/';
const snapshot = {
  schemaVersion: 1,
  fetchedAt: '2026-11-28T18:30:00+00:00',
  lines: [{ Id: 1, Name: 'M2', IsActive: true }],
  groups: [{ Group: 'M', Name: 'Metro Hatları', Lines: { 1: 'M2' } }],
  stations: [{ Id: 101, LineId: 1, Name: 'Taksim' }],
  announcements: [],
};

test('loads a current CMS snapshot with an intentionally empty announcements list', async () => {
  const result = await readMetroSnapshot(base, async (url) => {
    assert.equal(String(url), `${base}current.json`);
    return Response.json(snapshot);
  });
  assert.equal(result.stations[0]?.LineId, 1);
  assert.deepEqual(result.announcements, []);
});

test('falls back to the previous CMS snapshot when the current stations refer to the wrong line', async () => {
  const requests: string[] = [];
  const result = await readMetroSnapshot(base, async (url) => {
    requests.push(String(url));
    return Response.json(requests.length === 1
      ? { ...snapshot, stations: [{ Id: 101, LineId: 99, Name: 'Taksim' }] }
      : snapshot);
  });
  assert.deepEqual(requests, [`${base}current.json`, `${base}previous.json`]);
  assert.equal(result.lines[0]?.Name, 'M2');
});

test('reports unavailable data when both CMS snapshots are missing', async () => {
  await assert.rejects(readMetroSnapshot(base, async () => new Response(null, { status: 404 })),
    /Doğrulanmış Metro İstanbul CMS paketi bulunamadı/);
});

test('lists canonical Metro URLs from the snapshot and keeps known CMS URLs during an outage', () => {
  const siteUrl = 'https://hizliulasim.com';
  const cmsM2 = { url: `${siteUrl}/rayli-sistemler/m2`, modified: '2026-04-03T16:31:03.000Z' };
  const inputs = { baseUrl: siteUrl, staticPaths: [], categories: [], cmsItems: [cmsM2], busCodes: [] };
  const directory = { url: `${siteUrl}/rayli-sistemler` };
  const m2 = { url: `${siteUrl}/rayli-sistemler/M2`, lastModified: cmsM2.modified };

  const groups = buildSitemapGroups({
    ...inputs,
    cmsItems: [...inputs.cmsItems, { url: `${siteUrl}/rayli-sistemler/obsolete` }],
    metroLineCodes: ['M2', 'M7'],
  });
  assert.deepEqual(groups.find(({ name }) => name === 'rayli-sistemler')?.entries, [
    directory,
    m2,
    { url: `${siteUrl}/rayli-sistemler/M7` },
  ]);
  assert.deepEqual(buildSitemapGroups(inputs).find(({ name }) => name === 'rayli-sistemler')?.entries, [
    directory,
    m2,
  ]);
});
