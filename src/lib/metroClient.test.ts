import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchMetroClientList } from './metroClient.ts';

test('reports an empty site line list as an error', async () => {
  await assert.rejects(fetchMetroClientList('lines', undefined, async (url) => {
    assert.equal(url, '/api/metro');
    return Response.json([]);
  }), /Metro İstanbul verisi alınamadı/);
});

test('requests stations only through the same-origin site API', async () => {
  const station = { Id: 22, LineId: 1 };
  const result = await fetchMetroClientList('stations', 1, async (url) => {
    assert.equal(url, '/api/metro/istasyonlar?hatId=1');
    return Response.json([station]);
  });
  assert.deepEqual(result, [station]);
});

test('accepts a successful empty announcements list', async () => {
  const result = await fetchMetroClientList('announcements', undefined, async (url) => {
    assert.equal(url, '/api/metro/duyurular');
    return Response.json([]);
  });
  assert.deepEqual(result, []);
});

test('requests the selected line or general announcements from the site API', async () => {
  await fetchMetroClientList('announcements', 7, async (url) => {
    assert.equal(url, '/api/metro/duyurular?hatId=7');
    return Response.json([]);
  });
  await fetchMetroClientList('announcements', 'general', async (url) => {
    assert.equal(url, '/api/metro/duyurular?scope=general');
    return Response.json([]);
  });
});
