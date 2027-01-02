import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sequencePath } from './walk-city.mjs';
import { graphName } from '../../src/lib/transit/reviewed-network.ts';
import { evaluateWalks, refresh } from './istanbul-walk-refresh.mjs';
import { municipalEvidence, bounds } from './walk-evidence.mjs';
import { baseline, fingerprints, checkOsm, zones } from './walk-sources.mjs';
import { hour, districtSamples, originalSeven, reviewWalks, reviewedPath, reviewFile } from '../../src/lib/transit/mobility-reviews.ts';
import { mobilityPlanner } from '../../src/lib/transit/mobility-route.ts';
import { walkingNetwork } from '../../src/lib/transit/mobility-source.ts';
import { mobilityArea, sidewalkGaps } from '../../src/lib/transit/mobility.ts';

const walk = originalSeven[1];
const [, origin, destination] = walk;
const now = Date.now();
const stamp = new Date(now - 1000).toISOString();
const node = (id, [lat, lon], tags) => ({ type: 'node', id, lat, lon, tags });
const way = (id, nodes, highway, tags) => ({ type: 'way', id, nodes, tags: { highway, ...tags } });
const collection = features => ({ type: 'FeatureCollection', features });
const geo = (type, coordinates, properties = {}) => ({ type: 'Feature', geometry: { type, coordinates }, properties });
const ibb = (gates = [], streets = []) => municipalEvidence([bounds(walk)], collection(gates), collection(streets));
const access = { date: stamp, features: [], bbox: mobilityArea };
const roads = (tags, atStart, others = []) => ({ osm3s: { timestamp_osm_base: stamp }, elements: [
  node(1, origin, atStart), node(2, destination), way(3, [1, 2], 'footway', tags), ...others,
] });
const states = (data, city = ibb()) => evaluateWalks(data, access, city, () => 0, [walk]).map(x => x.state);

test('requires a connected step-free path, not a nearby crossing, a changed name or a slip road', () => {
  assert.deepEqual(states(roads({})), ['verified', 'verified']);
  assert.deepEqual(states(roads({ wheelchair: 'no' })), ['no_route', 'verified']);
  assert.deepEqual(states(roads({ stroller: 'no' })), ['verified', 'no_route']);
  for (const tags of [{ highway: 'primary_link', foot: 'yes' }, { highway: 'steps' }, { incline: '10%' },
    { highway: 'residential', foot: 'yes', name: 'Changed' }, { highway: 'service', sidewalk: 'separate' },
    { footway: 'crossing' }, { access: 'private' }, { smoothness: 'bad' }]) {
    assert.ok(!states(roads(tags)).includes('verified'), JSON.stringify(tags));
  }
  for (const tags of [{ highway: 'crossing' }, { kerb: 'raised' }, { kerb: 'lowered', 'kerb:height': '5cm' }])
    assert.ok(!states(roads({}, tags)).includes('verified'));
  assert.deepEqual(states(roads({}, { highway: 'crossing', kerb: 'flush' })), ['verified', 'verified']);
  const shared = roads({}, {}, [node(4, [41.0022, 28.862]), way(5, [1, 4], 'primary')]);
  assert.ok(!states(shared).includes('verified'));
});

test('İBB lines must continuously match and have profile-specific OSM evidence, vehicle gates do not count', () => {
  const a = [...origin].reverse(), b = [...destination].reverse();
  const line = geo('LineString', [a, b]);
  const tags = { highway: 'residential', foot: 'designated', wheelchair: 'yes' };
  assert.deepEqual(states(roads(tags), ibb([], [line])), ['verified', 'preview']);
  assert.ok(!states(roads({ highway: 'residential' }), ibb([], [line])).includes('verified'));
  assert.ok(!states(roads(tags), ibb([], [geo('LineString', [a, [a[0], b[1]], b])])).includes('verified'));
  const gate = geo('Point', a, { GATE_NAME: 'ARAÇ ALT GEÇİDİ' });
  assert.ok(!states(roads({ tunnel: 'yes' }), ibb([gate])).includes('verified'));
});

test('source validation includes every district and detects deletion as well as edits', () => {
  const data = { gates: collection([]), streets: collection([]), osm: roads({}) };
  const initial = fingerprints(data);
  data.osm.elements.reverse();
  assert.deepEqual(fingerprints(data), initial);
  assert.throws(() => checkOsm(data.osm, now), /kapsamı eksik/);
  data.osm.elements.pop();
  assert.notEqual(fingerprints(data).osm, initial.osm);
  assert.throws(() => checkOsm(data.osm, now), /düğümü/);
  assert.throws(() => checkOsm(roads({}), now + 37 * hour), /Eski/);
  assert.throws(() => checkOsm(roads({}), now, new Date(now).toISOString()), /Eski/);
  assert.throws(() => checkOsm({ ...roads({}), remark: 'timeout' }, now), /eksik/);
});

// Synthetic dense districts, with isolated streets away from every endpoint.
// Never write the fixture to the application's real review file.
function fixture() {
  const osm = roads({ wheelchair: 'no' });
  const elements = osm.elements;
  elements.push(node(6, [41.002, 28.858], { kerb: 'raised' }), node(7, [41.002, 28.857]),
    node(8, [41.002, 28.856]), way(9, [7, 8], 'steps'), way(10, [6, 7], 'footway'));
  for (const [name, [lat, lon]] of districtSamples) {
    const id = elements.length + 100;
    elements.push(node(id, [lat - .009, lon]), node(id + 1, [lat - .009, lon + .001]));
    for (let i = 0; i < baseline[name]; i++) elements.push(way(10000 + elements.length, [id, id + 1], 'construction'));
  }
  return { osm, gates: collection(Array(1500).fill(geo('Point', [29, 41], { GATE_NAME: 'test' }))),
    streets: collection(Array(2000).fill(geo('LineString', [[29, 41], [29, 41.001]]))) };
}

test('local refresh, unchanged data, İBB edit, OSM edit, removal, failure and retry all use the same 92 slots', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'hu-review-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, reviewFile);
  const source = fixture();
  let calls = 0;
  const run = (delta, ifDue = false) => refresh({ file, ifDue, now: now + delta,
    fetchSources: async () => { calls++; return source; } });
  const first = await run(0);
  assert.equal(first.results.length, 92);
  assert.equal(zones.length, 39);
  assert.equal(first.coverage.length, 39);
  assert.equal(districtSamples.length, 39);
  assert.equal(originalSeven.length, 7);
  assert.equal(new Set(reviewWalks.map(([, a, b]) => JSON.stringify([a, b]))).size, 46);
  const nearby = districtSamples.find(([name]) => name === walk[0]);
  assert.equal(reviewedPath(first, nearby, 'stroller', now), null);
  assert.match(await readFile(join(dir, '.tmp/istanbul-walks/durum.md'), 'utf8'), /Önceki yedi hedef/);
  assert.equal(reviewedPath(first, walk, 'wheelchair', now), null);
  assert.ok(reviewedPath(first, walk, 'stroller', now).mobility.turns.length);
  assert.equal(reviewedPath(first, walk, 'stroller', now + 8 * hour), undefined);
  const local = await refresh({ file, recheck: true, now: now + 500, fetchSources: () => assert.fail('network') });
  assert.equal(local.checked, first.checked);
  assert.equal(local.evaluated, now + 500);
  assert.equal(local.graphHash, first.graphHash);
  assert.equal(local.resultsHash, first.resultsHash);
  await assert.rejects(refresh({ file, recheck: true, now: now + 8 * hour }), /Güncel yaya/);
  assert.equal(await run(1000, true), undefined);
  assert.equal(calls, 1);
  const second = await run(6 * hour, true);
  assert.deepEqual(second.changed, []);
  assert.equal(second.evaluated, local.evaluated);
  source.gates.features[0] = geo('Point', [29, 41], { GATE_NAME: 'new' });
  const municipal = await run(6 * hour + 1);
  assert.deepEqual(municipal.changed, ['gates']);
  assert.equal(municipal.evaluated, municipal.checked);
  assert.equal(municipal.results.length, 92);
  source.osm.elements[2].tags.wheelchair = 'yes';
  const both = await run(6 * hour + 2);
  assert.deepEqual(both.changed, ['osm']);
  assert.ok(reviewedPath(both, walk, 'wheelchair', both.checked));
  source.osm.elements.splice(2, 1);
  const removed = await run(6 * hour + 3);
  for (const p of ['wheelchair', 'stroller']) assert.equal(reviewedPath(removed, walk, p, removed.checked), null);
  await assert.rejects(run(37 * hour), /Eski/);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).failed, true);
  assert.equal(await run(37 * hour + 1, true), undefined);
  source.osm.osm3s.timestamp_osm_base = new Date(now + 38 * hour).toISOString();
  assert.equal((await run(38 * hour, true)).results.length, 92);
});

test('the development walking planner consumes the approved geometry and turns only for its own profile', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'hu-planner-'));
  const cwd = process.cwd(), env = process.env.NODE_ENV;
  t.after(() => {
    process.chdir(cwd);
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
    return rm(dir, { recursive: true, force: true });
  });
  const file = join(dir, reviewFile);
  const source = fixture();
  const report = await refresh({ file, fetchSources: async () => source });
  await cp('public/terrain/istanbul-v2', join(dir, 'public/terrain/istanbul-v2'), { recursive: true });
  process.env.NODE_ENV = 'development';
  process.chdir(dir);
  for (const profile of ['wheelchair', 'stroller']) {
    const paths = await walkingNetwork();
    const query = { origin, destination, preference: profile, travelMode: 'walking', departureAt: new Date() };
    const results = mobilityPlanner(query, profile, paths).walking(new Date());
    assert.equal(paths(destination, origin, profile).length, profile === 'stroller' ? 1 : 0);
    // Both endpoints are inside the edge and absent from the fixed reports.
    const at = t => origin.map((x, i) => x + t * (destination[i] - x));
    const selected = paths(at(.21), at(.74), profile, true);
    assert.equal(selected.length, profile === 'stroller' ? 1 : 0);
    if (selected.length) assert.ok(selected.every(p => p.mobility.turns.length && !p.mobility.sidewalkGaps));
    if (profile === 'wheelchair') assert.deepEqual(results, []);
    else {
      assert.equal(results.length, 1);
      assert.deepEqual(sidewalkGaps(results[0]), []);
      assert.ok(results[0].steps[0].mobility.turns.length);
    }
  }

  // Do not reuse the cached graph after the pointer expires, fails, or changes.
  for (const patch of [{ failed: true }, { checked: now - 8 * hour }, { graphHash: '0'.repeat(64) }]) {
    await writeFile(file, JSON.stringify({ ...report, ...patch }));
    assert.deepEqual((await walkingNetwork())(origin, destination, 'stroller'), []);
  }
  await writeFile(file, JSON.stringify(report));
  await writeFile(join(dir, '.tmp/istanbul-walks', graphName(report.graphHash)), 'incomplete');
  assert.deepEqual((await walkingNetwork())(origin, destination, 'stroller'), []);
  process.chdir(cwd);
  const repaired = await refresh({ file, fetchSources: async () => source });
  assert.equal(repaired.evaluated, repaired.checked);
  process.chdir(dir);
  assert.equal((await walkingNetwork())(destination, origin, 'stroller').length, 1);
});

test('daily updates use numeric Geofabrik sequences only', () => {
  assert.equal(sequencePath(5019), '000/005/019.osc.gz');
  assert.throws(() => sequencePath(-1));
  assert.throws(() => sequencePath(3.1));
  assert.throws(() => graphName('../outside'));
});


test('a mapped pedestrian approach can end before a lift gate, never on it, across it or as a transfer', () => {
  const point = x => [41, 29 + x / 83920];
  const gate = { barrier: 'lift_gate' };
  const run = (metres, reverse = false, tags = gate, road = {}, approach = 80) => {
    const data = { elements: [node(1, point(0)), node(2, point(approach)), node(3, point(100), tags),
      node(4, point(160)), node(5, point(190)),
      way(6, reverse ? [5, 4, 3, 2, 1] : [1, 2, 3, 4, 5], 'pedestrian', road)], osm3s: { timestamp_osm_base: stamp } };
    return evaluateWalks(data, access, ibb(), () => 0, [['Giriş', point(0), point(metres)]]);
  };
  for (const reverse of [false, true]) {
    for (const r of run(99, reverse)) {
      assert.equal(r.state, 'verified');
      assert.ok(r.path.mobility.endsBeforeGate);
      assert.match(r.path.mobility.turns.at(-1).instruction, /Bariyerden önce/);
      assert.ok(r.path.coordinates.every(p => p[1] < point(100)[1]));
      const planner = mobilityPlanner({ origin: point(0), destination: point(190), travelMode: 'bus',
        departureAt: new Date() }, r.profile, () => [r.path]);
      assert.deepEqual(planner.stops([{ stop: { stopId: 'A', latitude: 41, longitude: point(99)[1] },
        distanceMeters: 99 }], 'access'), []);
    }
    for (const m of [100, 100.4])
      assert.ok(run(m, reverse, gate, {}, 99).every(r => r.state !== 'verified'), 'do not snap around a short gate edge');
    for (const m of [100, 100.4, 101, 135, 180])
      assert.ok(run(m, reverse).every(r => r.state !== 'verified'), 'must not cross ' + m);
  }
  for (const t of [{ barrier: 'gate' }, { ...gate, access: 'private' }, { ...gate, kerb: 'raised' }])
    assert.ok(run(99, false, t).every(r => r.state !== 'verified'));
  for (const t of [{ highway: 'residential' }, { incline: '15%' }, { footway: 'crossing' }])
    assert.ok(run(99, false, gate, t).every(r => r.state !== 'verified'));
});

test('both Bahariye Yolu profiles end on the approach side of the OSM lift gate', () => {
  const walk = districtSamples.find(([name]) => name === 'Eyüpsultan');
  // OSM ways 1457528474 and 217105975, lift_gate node 14064745607.
  const coords = [[41.0477979, 28.9327163], [41.0484859, 28.9334101], [41.0496393, 28.9340237],
    [41.0497019, 28.9340184], [41.0498542, 28.9339661]];
  const data = { osm3s: { timestamp_osm_base: stamp }, elements: [
    ...coords.map((p,i) => node(i+1, p, i === 3 ? { barrier: 'lift_gate' } : undefined)),
    way(10,[1,2], 'pedestrian'), way(11,[2,3,4,5], 'pedestrian'),
  ] };
  for (const r of evaluateWalks(data, access, ibb(), () => 0, [walk, ['Ötesi', walk[1], coords[4]]])) {
    if (r.district === 'Ötesi') assert.notEqual(r.state, 'verified');
    else {
      assert.equal(r.state, 'verified');
      assert.ok(r.path.mobility.endsBeforeGate);
      assert.ok(r.path.coordinates.at(-1)[0] < coords[3][0]);
    }
  }
});

test('Kadıköy signal and tram crossings require evidence on the approach as well as on the primary road', () => {
  // OSM way 1020530417 crosses busway 152447454 and primary 179197268.
  const coords = [[40.991196, 29.0247131], [40.9912586, 29.0248859],
    [40.9913195, 29.0249072], [40.9913362, 29.0249118]];
  const name = 'Söğütlüçeşme Caddesi';
  const signal = { highway: 'traffic_signals', crossing: 'traffic_signals' };
  const tram = { ...signal, railway: 'tram_crossing' };
  const run = (first, second, bypass = []) => {
    const data = { osm3s: { timestamp_osm_base: stamp }, elements: [
      node(1, coords[0]), node(2, coords[1], first), node(3, coords[2], second), node(4, coords[3]),
      node(5, [40.99125, 29.0252]), node(6, [40.9913, 29.0252]),
      way(7, [4, 3, 2, 1], 'footway'), way(8, [2, 5], 'busway', { name }),
      way(9, [3, 6], 'primary', { name }), ...bypass,
    ] };
    return evaluateWalks(data, access, ibb(), () => 0, [['Kadıköy', coords[0], coords[3]]]);
  };
  for (const r of run(tram, signal)) {
    assert.equal(r.state, 'preview');
    assert.deepEqual(r.path.mobility.turns, []);
    assert.deepEqual(r.path.mobility.sidewalkGaps, [{ start: 0, end: 3, street: name, meters: r.path.meters }]);
  }
  // Synthetic future evidence. A single cut or signals alone cannot authorize a route.
  const clear = { ...signal, kerb: 'lowered' };
  for (const first of [tram, { ...tram, kerb: 'lowered', 'kerb:height': '5cm' }, { highway: 'traffic_signals', kerb: 'flush' }])
    assert.ok(run(first, clear).every(r => r.state !== 'verified'));
  assert.ok(run({ ...tram, kerb: 'flush' }, clear).every(r => r.state === 'verified'));
  const alternative = [node(10, [40.9913, 29.02445]), way(11, [1, 10, 4], 'footway')];
  for (const r of run(tram, signal, alternative)) {
    assert.equal(r.state, 'verified');
    assert.ok(r.path.mobility.turns.length);
    assert.deepEqual(r.path.coordinates[1], [40.9913, 29.02445]);
  }
});
