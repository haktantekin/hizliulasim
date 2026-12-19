import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchTransitGuidePoints } from '../../../../services/wordpress.ts';
import { parkingPoints } from '../../../../lib/transit/parking-points.ts';
import { createTransitPointsHandler } from './handler.ts';

function request(layer: string) {
  return new Request(`https://hizliulasim.com/api/transit/points?layer=${layer}`);
}

function guidePost(id: number, slug: string, latitude: string, longitude: string) {
  return {
    id, slug, categories: [37, 57],
    title: { rendered: `Rehber ${id} &amp; Ulaşım` },
    hizliulasim_meta: { _hizliulasim_latitude: latitude, _hizliulasim_longitude: longitude },
  };
}

function guideFeed(lastPage: Response) {
  return async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/categories')) {
      return Response.json([
        { id: 37, slug: 'ulasim-rehberi', parent: 0 },
        { id: 57, slug: 'ulasim-yapilari', parent: 37 },
      ], { headers: { 'X-WP-TotalPages': '1' } });
    }
    assert.equal(url.searchParams.get('status'), 'publish');
    assert.equal(url.searchParams.get('categories'), '37,57');
    if (url.searchParams.get('page') === '2') return lastPage;
    return Response.json([
      guidePost(1, 'gayrettepe', '41.0648', '29.0058'),
      guidePost(2, 'kordon', '38.4368', '27.1406'),
      guidePost(3, 'eksik', '', ''),
    ], { headers: { 'X-WP-TotalPages': '2' } });
  };
}

test('returns guides from each published page with their site links and eligible coordinates', async () => {
  const get = createTransitPointsHandler({
    parking: async () => { throw new Error('Unexpected parking request'); },
    guides: () => fetchTransitGuidePoints(guideFeed(Response.json([
      guidePost(4, 'kagithane', '41.0854', '28.972'),
    ], { headers: { 'X-WP-TotalPages': '2' } }))),
    toilets: async () => { throw new Error('The guides request should not fetch toilets'); },
    restaurants: async () => { throw new Error('The guides request should not fetch restaurants'); },
  });

  const response = await get(request('guides'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control') ?? '', /s-maxage=300/);
  assert.deepEqual(await response.json(), {
    points: [
      { id: '1', name: 'Rehber 1 & Ulaşım', latitude: 41.0648, longitude: 29.0058, href: '/ulasim-rehberi/ulasim-yapilari/gayrettepe' },
      { id: '4', name: 'Rehber 4 & Ulaşım', latitude: 41.0854, longitude: 28.972, href: '/ulasim-rehberi/ulasim-yapilari/kagithane' },
    ],
  });
});

test('a failed WordPress page is retriable and cannot cache a partial guide list', async () => {
  const get = createTransitPointsHandler({
    parking: async () => { throw new Error('Unexpected parking request'); },
    guides: () => fetchTransitGuidePoints(guideFeed(new Response(null, { status: 503 }))),
    toilets: async () => [],
    restaurants: async () => [],
  });

  const guideResponse = await get(request('guides'));
  assert.equal(guideResponse.status, 503);
  assert.equal(guideResponse.headers.get('cache-control'), 'no-store');
  assert.equal((await get(request('toilets'))).status, 200);
  assert.equal((await get(request('other'))).status, 400);
});

test('serves restaurant pins with their addresses through the requested layer', async () => {
  const point = { id: 'capa', name: 'Çapa Kent Lokantası', latitude: 41.016, longitude: 28.934, address: 'Şehremini, Fatih' };
  const get = createTransitPointsHandler({
    parking: async () => { throw new Error('Unexpected parking request'); },
    guides: async () => { throw new Error('Unexpected guide request'); },
    toilets: async () => { throw new Error('Unexpected toilets request'); },
    restaurants: async () => [point],
  });

  const response = await get(request('restaurants'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { points: [point] });
});

test('serves only routable İSPARK coordinates, marks closed parks and handles unavailable data', async () => {
  const park = {
    parkID: 3068, parkName: 'Meydan', district: 'ÜMRANİYE', lat: '41,0246', lng: '29.0915',
    workHours: '24 Saat', capacity: 40, emptyCapacity: 3, isOpen: 1, parkType: 'KAPALI OTOPARK', freeTime: 15,
  };
  const parks = [park, { ...park, parkID: 2, lat: '38.1' }, { ...park, parkID: 3, lng: '' },
    { ...park, parkID: 4, isOpen: 0 }, { ...park, parkID: 5, lat: '41.0x' }];
  const other = async () => { throw new Error('Unexpected layer'); };
  const get = createTransitPointsHandler({
    guides: other, toilets: other, restaurants: other, parking: async () => parkingPoints(parks),
  });
  const response = await get(request('parking'));
  assert.equal(response.status, 200);
  const { points } = await response.json();
  assert.equal(points.length, 2);
  assert.deepEqual(points[0], {
    id: '3068', name: 'Meydan', latitude: 41.0246, longitude: 29.0915,
    address: 'ÜMRANİYE · 24 Saat · Son kayıt: Açık · 3/40 boş yer',
  });
  assert.match(points[1].address, /Kapalı$/u);
  parks.length = 0;
  assert.equal((await get(request('parking'))).status, 503);
});
