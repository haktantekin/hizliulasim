import assert from 'node:assert/strict';
import test from 'node:test';
import { mapLimit, reserveGoogle, sameSiteMapRequest } from './quota.ts';
import { roadPath, validRoadPoint } from './road.ts';
import { readRoadTarget, roadUrl } from './road-url.ts';
import { rankRoutes } from './google-transit.ts';
import { prioritizeExactPlace } from '../transit/destination-suggestions.ts';
import { buildWalkingItinerary } from '../transit/walking-route.ts';
import type { TransitRouteRequest } from '../transit/contracts.ts';

const example: TransitRouteRequest = {
  origin: [41.0577, 28.86551], destination: [41.06275, 28.99311], departureAt: new Date(),
  travelMode: 'transit', preference: 'fastest',
};

test('Esenler district precedes the coach station, without changing the input list', () => {
  const list = [{id:'1', description:'Esenler Otogarı, İstanbul'}, {id:'2', description:'Esenler/İstanbul, Türkiye'}];
  assert.equal(prioritizeExactPlace(' esenler ', list)[0].id, '2');
  assert.equal(list[0].id, '1');
});

test('destination links preserve Turkish names and mode, and never include the starting point', () => {
  const params = new URL(roadUrl(...example.destination, 'Şişli & Cevahir', 'driving'), 'https://example.org').searchParams;
  assert.deepEqual(readRoadTarget(params), {destination: example.destination, name:'Şişli & Cevahir', mode:'driving'});
  assert.equal(params.has('origin'), false);
  assert.equal(readRoadTarget(new URLSearchParams('rota=28,41')), undefined);
  assert.equal(validRoadPoint([41, '29']), false);
});

test('walking and transit use the same ranking metrics, including the user preference', () => {
  const route = buildWalkingItinerary(example, new Date(), [example.origin, example.destination], 400, 550, 'local', []);
  const longer = {...route, walkingMinutes: 1, durationMinutes: 30, transferCount: 1};
  assert.deepEqual(rankRoutes([longer, route], example, 1), [route]);
  assert.deepEqual(rankRoutes([route, longer], {...example, preference: 'less-walking'}, 1), [longer]);
  assert.deepEqual(rankRoutes([longer, route], {...example, preference: 'fewer-transfers'}, 1), [route]);
});

test('same-origin JSON requires matching host and rejects cross-site browser requests', () => {
  function request(origin: string, site = 'same-origin') {
    return new Request('https://localhost/api/maps/permit', {method:'POST', headers: {
      'content-type':'application/json; charset=utf-8', host:'example.org', origin, 'sec-fetch-site': site,
    }});
  }
  assert.equal(sameSiteMapRequest(request('https://example.org')), true);
  assert.equal(sameSiteMapRequest(request('https://other.org')), false);
  assert.equal(sameSiteMapRequest(request('https://example.org', 'cross-site')), false);
});

test('limits fail closed, cannot exceed 9000, and never approve failed CMS responses', async t => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = {...previous, NODE_ENV: 'production', MAP_QUOTA_SECRET: 'a'.repeat(32),
    NEXT_PUBLIC_WP_API_URL: 'https://example.org/wp-json/wp/v2', GOOGLE_MAP_MONTHLY_LIMIT: '7', GOOGLE_ROUTE_MONTHLY_LIMIT: '0'};
  assert.deepEqual([undefined,'11000','bad','-1','0','20'].map(mapLimit), [9000,9000,0,0,0,20]);
  let calls = 0;
  const grant: typeof fetch = async (url, init) => {
    calls++;
    assert.equal(String(url), 'https://example.org/wp-json/hizliulasim/v1/maps/reserve');
    assert.equal(new Headers(init?.headers).get('X-HU-Maps')?.length, 64);
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(Object.keys(body).sort(), ['kind', 'limit', 'time']);
    assert.equal(body.kind, 'maps');
    assert.equal(body.limit, 7);
    return Response.json({allowed:true});
  };
  assert.equal(await reserveGoogle('routes', grant), false);
  assert.equal(await reserveGoogle('maps', grant), true);
  assert.equal(calls, 1);
  assert.equal(await reserveGoogle('maps', async () => Response.json({allowed:'true'})), false);
  assert.equal(await reserveGoogle('maps', async () => Response.json({allowed:true}, {status:500})), false);
  assert.equal(await reserveGoogle('maps', async () => { throw new Error(); }), false);
});

test('route quota exhausted or upstream Google quota error both use Mapbox', async t => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = {...previous, NODE_ENV:'production', MAP_QUOTA_SECRET:'b'.repeat(32), GOOGLE_MAPS_API_KEY:'test',
    GOOGLE_ROUTE_MONTHLY_LIMIT:'0', NEXT_PUBLIC_WP_API_URL:'https://example.org/wp-json/wp/v2', MAPBOX_PUBLIC_ACCESS_TOKEN:'test'};
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    calls.push(url.hostname);
    if (url.hostname === 'example.org') return Response.json({allowed:true});
    if (url.hostname === 'maps.googleapis.com') return Response.json({status:'OVER_QUERY_LIMIT'});
    return Response.json({code:'Ok', routes:[{geometry:'_p~iF~ps|U_ulLnnqC_mqNvxq`@', duration:123, distance:987}]});
  });
  const path = () => roadPath(example.origin, example.destination, 'walking', true);
  assert.equal((await path()).provider, 'mapbox');
  assert.deepEqual(calls, ['api.mapbox.com']);
  process.env.GOOGLE_ROUTE_MONTHLY_LIMIT = '1';
  assert.equal((await path()).provider, 'mapbox');
  assert.deepEqual(calls.slice(1), ['example.org', 'maps.googleapis.com', 'api.mapbox.com']);
});

test('walking guidance requests Turkish steps, joins street shapes and skips the arrival marker', async t => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = { ...previous, MAPBOX_PUBLIC_ACCESS_TOKEN: 'test' };
  const steps = [
    { geometry: '??gE?', distance: 110, maneuver: { instruction: 'yaya geçidi caddesinde devam edin.' } },
    { geometry: 'gE??gE', distance: 80, maneuver: { instruction: 'Ana Sokağı caddesine doğru sola dönün.' } },
    { geometry: '', distance: 0, maneuver: { type: 'arrive' } },
  ];
  const urls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(new URL(url));
    return Response.json({ code: 'Ok', routes: [{ geometry: '??gEgE', duration: 160, distance: 190, legs: [{ steps }] }] });
  });
  const route = async (guided: boolean) => roadPath(example.origin, example.destination, 'walking', false, undefined, guided);
  const result = await route(true);
  assert.equal(urls[0].searchParams.get('steps'), 'true');
  assert.equal(urls[0].searchParams.get('language'), 'tr');
  assert.deepEqual(result.coordinates, [[0, 0], [0.001, 0], [0.001, 0.001]]);
  assert.deepEqual(result.turns, [
    { start: 0, end: 1, meters: 110, instruction: 'Yaya geçidinde devam edin.' },
    { start: 1, end: 2, meters: 80, instruction: 'Ana Sokağı yönüne doğru sola dönün.' },
  ]);
  assert.equal((await route(false)).turns, undefined);
  assert.equal(urls[1].searchParams.has('steps'), false);
  steps[1].geometry = '';
  assert.equal((await route(true)).turns, undefined);
});

test('Google walking instructions are text and never fall back to another provider on a Google map', async t => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = { ...previous, NODE_ENV: 'production', GOOGLE_MAPS_API_KEY: 'test', MAP_QUOTA_SECRET: 'a'.repeat(32),
    GOOGLE_ROUTE_MONTHLY_LIMIT: '4', NEXT_PUBLIC_WP_API_URL: 'https://example.org/wp-json/wp/v2', MAPBOX_PUBLIC_ACCESS_TOKEN: 'test' };
  const hosts: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const host = new URL(input).hostname;
    hosts.push(host);
    if (host === 'example.org') return Response.json({ allowed: true });
    const distance = { value: 120 };
    const polyline = { points: '??gE?' };
    const steps = [{ distance, polyline, html_instructions: '<b>Sağa</b> dönün' }];
    return Response.json({ status: 'OK', routes: [{ overview_polyline: polyline, legs: [{ duration: { value: 90 }, distance, steps }] }] });
  });
  const get = () => roadPath(example.origin, example.destination, 'walking', true, undefined, true);
  assert.equal((await get()).turns?.[0].instruction, 'Sağa dönün');
  process.env.GOOGLE_ROUTE_MONTHLY_LIMIT = '0';
  await assert.rejects(get);
  assert.deepEqual(hosts, ['example.org', 'maps.googleapis.com']);
});
