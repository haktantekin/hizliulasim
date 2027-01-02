import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ISTANBUL_DISTRICTS } from '../districts.ts';
import { findSlopeDetour, reviewedNetwork, selectPreviews } from './reviewed-network.ts';
import { buildTransitJourney } from './journey.ts';
import { pedestrianNetwork } from './mobility-network.ts';
import { loadPedestrianNetwork, localTerrain } from './mobility-source.ts';
import { buildTransitPlannerUrl, parseTransitPlannerUrl } from './share-url.ts';
import { profileWalk } from './walk-elevation.ts';
import { sidewalkWarnings, walkWarnings, type AccessSnapshot } from './walk-access.ts';
import { mobilityLevel, sidewalkGapColor, sidewalkGaps } from './mobility.ts';
import { buildTransitMapModel, paintedSegments } from './map-model.ts';
import type { Coordinate } from './contracts.ts';
import { createPlannerState, reducePlanner } from './presentation.ts';
import { districtWalks, originalSeven } from './mobility-reviews.ts';
import { mobilityPlanner } from './mobility-route.ts';
import { compareItineraries } from './itinerary-ranking.ts';

const a: Coordinate = [41, 29],
  b: Coordinate = [41, 29.002];
const shortcuts = [0, 1, 0, 0, 0, 1, 2, 0, 0, 0, 2, 3, 0, 0, 0];
const detour = [1, 4, 1, 0, 0, 4, 5, 1, 0, 0, 5, 2, 1, 0, 0];
const xy = [41, 29, 41, 29.0004, 41, 29.0016, 41, 29.002, 41.0005, 29.0004, 41.0005, 29.0016].map((x) =>
  Math.round(1e6 * x),
);
function routes(edges = shortcuts, features: AccessSnapshot['features'] = []) {
  return pedestrianNetwork(
    { edges, names: ['Kestirme', 'Yan yol'], xy },
    { bbox: [40, 28, 42, 30], features },
    () => 40,
  );
}
const profiles = ['wheelchair', 'stroller'] as const;

test('hill detours require a real bypass at the same endpoints and cannot authorize guidance', () => {
  const sample = ([lat, lon]: Coordinate) =>
    Math.max(0, 12 - Math.abs(lon - 29.001) * 24000 - Math.abs(lat - 41) * 32000);
  for (const profile of profiles) {
    const direct = routes()(a, b, profile)[0];
    const original = { ...direct, mobility: { ...direct.mobility, steepMeters: 60 } };
    const path = routes([...shortcuts, ...detour])(a, b, profile, true).find(p => p.coordinates.some(([y]) => y > 41))!;
    const bypass = { ...path, mobility: { ...path.mobility,
      sidewalkGaps: [{ street: 'Yan yol', start: 1, end: 2, meters: 55 }] } };
    const result = findSlopeDetour(original, sample, (hill, links) => {
      assert.equal(links, false);
      return hill.cost === 'sustained' ? bypass : undefined;
    });
    assert.ok(result);
    assert.equal(result.mobility.steepMeters, 0);
    assert.deepEqual(result.mobility.turns, []);
    assert.equal(result.mobility.verified, undefined);
    assert.deepEqual(result.mobility.sidewalkGaps, bypass.mobility.sidewalkGaps);
    assert.ok(path.mobility.turns.length);
    assert.equal(findSlopeDetour(original, sample, () => path), undefined);
    assert.equal(findSlopeDetour(original, () => undefined, () => bypass), undefined);
    assert.equal(findSlopeDetour(original, sample, () => ({ ...bypass, meters: 13000 })), undefined);
    assert.equal(findSlopeDetour(original, sample, () => ({ ...bypass,
      coordinates: bypass.coordinates.slice(1) })), undefined);
    for (const overrides of [{ endsBeforeGate: true }, { steepMeters: 58 },
      { profile: profile === 'wheelchair' ? 'stroller' as const : 'wheelchair' as const }]) {
      assert.equal(findSlopeDetour(original, sample, () => ({
        ...bypass, mobility: { ...bypass.mobility, ...overrides },
      })), undefined);
    }
    assert.equal(findSlopeDetour(original, sample, () => ({ ...bypass, coordinates: original.coordinates })), undefined);
    assert.equal(findSlopeDetour(original, p => p[0] > 41.0002 ? 60 : sample(p), () => bypass), undefined);
  }
});

test('only fully reviewed walks authorize directions, and reported barriers outrank gaps', () => {
  assert.equal(mobilityLevel(), undefined);
  const now = new Date();
  for (const preference of profiles) {
    const route = (mask: number, terrain: (p: Coordinate) => number) => {
      const paths = reviewedNetwork({ xy, edges: shortcuts, names: ['Test'], reviewMasks: [0, mask, 0] },
        { bbox: [40, 28, 42, 30], features: [] }, terrain);
      return mobilityPlanner({ origin: a, destination: b, departureAt: now, travelMode: 'walking', preference },
        preference, paths).walking(now)[0];
    };
    const verified = route(0, () => 0);
    assert.equal(mobilityLevel(verified), 'verified');
    assert.ok(buildTransitJourney(verified).length);
    const partial = route(3, () => 0);
    assert.equal(mobilityLevel(partial), 'partial');
    assert.deepEqual(buildTransitJourney(partial), []);
    for (const kind of ['steps', 'kerb'] as const) {
      const warnings = walkWarnings(partial.steps[0].geometry, 0, {
        bbox: [40, 28, 42, 30], features: [kind === 'steps'
          ? { kind, osm: 'way/1', points: [[41, 29.0009], [41, 29.0011]] }
          : { kind, osm: 'node/1', points: [[41, 29.001]] }],
      });
      assert.equal(mobilityLevel(partial, warnings), 'obstacle');
    }
    const terrain = ([, lon]: Coordinate) => (lon - 29) * 15_000;
    for (const mask of [0, 3]) {
      const steep = route(mask, terrain);
      assert.equal(mobilityLevel(steep), 'obstacle');
      assert.deepEqual(buildTransitJourney(steep), []);
      const step = steep.steps[0];
      assert.ok(step.kind === 'walk' && step.mobility);
      assert.deepEqual(step.mobility.turns, []);
      const elevation = profileWalk(step.geometry, terrain);
      assert.ok(elevation);
      const model = buildTransitMapModel(steep, null, undefined, new Map([[step.geometry, elevation]]));
      assert.ok(paintedSegments(model).some(run => run.color === '#d72c45'));
    }
  }
});

test('previews keep distinct trade-offs, avoid additional obstacles and never inherit navigation', () => {
  const [base] = routes()(a, b, 'wheelchair');
  const path = (meters: number, missing: number, steepMeters = 0) => ({
    ...base, meters, mobility: { ...base.mobility, steepMeters, verified: true as const,
      sidewalkGaps: [{ start: 0, end: 1, street: 'Test', meters: missing }] },
  });
  const choices = selectPreviews([path(180, 50), path(200, 12), path(200, 12), path(165, 5, 25), path(400, 1)]);
  assert.deepEqual(choices.map(p => p.meters), [200, 180]);
  for (const item of choices) {
    assert.deepEqual(item.mobility.turns, []);
    assert.equal(item.mobility.verified, undefined);
  }
  assert.equal(selectPreviews([path(200, 50), path(205, 12)]).length, 1);
});

test('mapped preview lengths add up to the displayed distance and cannot unlock directions', () => {
  const edges = [...shortcuts];
  edges[7] = 1;
  const paths = pedestrianNetwork(
    { xy, edges, names: ['Birinci sokak', 'İkinci sokak'], reviewMasks: [1, 1, 1] },
    { bbox: [40, 28, 42, 30], features: [] }, () => 0,
  );
  const [chair] = paths(a, b, 'wheelchair');
  const gaps = chair.mobility.sidewalkGaps!;
  assert.equal(gaps.length, 3);
  assert.equal(gaps.reduce((sum, gap) => sum + gap.meters, 0), chair.meters);
  assert.ok(gaps.every(gap => gap.meters > 0));
  assert.deepEqual(chair.mobility.turns, []);
  const [stroller] = paths(a, b, 'stroller');
  assert.equal(stroller.mobility.sidewalkGaps, undefined);
  assert.ok(stroller.mobility.turns.length);
});

test('preview pins next to a junction keep the actual crossing gap and do not authorize a shortcut', () => {
  const points = xy.slice();
  points[5] = 29001878; // The final crossing is 10.2 m. Adding the spurious arm rounds the sum up to 11 m.
  const graph = { xy: points, edges: shortcuts, names: ['Kavşak', 'Sokak'], reviewMasks: [3, 0, 3] };
  const paths = reviewedNetwork(graph, { bbox: [40, 28, 42, 30], features: [] }, () => 0);
  for (const profile of profiles) {
    for (const reverse of [false, true]) {
      const query = (pin: Coordinate, preview: boolean) =>
        paths(reverse ? b : pin, reverse ? pin : b, profile, false, preview);
      const pin: Coordinate = [41.000005, 29.000396];
      const [near] = query(pin, true);
      assert.deepEqual(query(pin, false), []);
      assert.deepEqual(near.coordinates.at(reverse ? -1 : 0), [41, 29.0004]);
      assert.equal(near.mobility.approachMeters, 1);
      assert.equal(near.mobility.sidewalkGaps?.length, 1);
      assert.equal(near.mobility.sidewalkGaps?.[0].meters, 10);
      assert.deepEqual(near.mobility.turns, []);
      assert.equal(query([41, 29.00038], true)[0].mobility.sidewalkGaps?.length, 2);
    }
  }
});

test('a mapped barrier cutting a street without a shared node is re-routed or rejected', () => {
  for (const feature of [
    { kind: 'kerb' as const, osm: 'node/1', points: [[41, 29.001] as Coordinate] },
    { kind: 'steps' as const, osm: 'way/2', points: [[41, 29.0009] as Coordinate, [41, 29.0011] as Coordinate] },
  ]) {
    for (const p of profiles) {
      assert.deepEqual(routes(shortcuts, [feature])(a, b, p), []);
      const [result] = routes([...shortcuts, ...detour], [feature])(a, b, p);
      assert.ok(result.coordinates.some(([y]) => y > 41));
      assert.ok(result.mobility.turns.some((t) => t.instruction.includes('Yan yol')));
    }
  }
});

test('avoid steep edges uphill and downhill, honor wheelchair and stroller access independently', () => {
  const run = (flag: number, slope: number) => {
    const edges = [...shortcuts, ...detour];
    edges[8] = flag;
    edges[9] = slope;
    return routes(edges);
  };
  for (const p of profiles) {
    const go = run(0, 110);
    for (const [from, to] of [
      [a, b],
      [b, a],
    ])
      assert.ok(go(from, to, p)[0].coordinates.some(([y]) => y > 41));
    assert.equal(
      run(1, 0)(a, b, p)[0].coordinates.some(([y]) => y > 41),
      p === 'wheelchair',
    );
    assert.equal(
      run(2, 0)(a, b, p)[0].coordinates.some(([y]) => y > 41),
      p === 'stroller',
    );
  }
  assert.equal(run(0, 0)(a, b, 'stroller', true).length, 2);
  assert.deepEqual(routes()([41.005, 29], b, 'wheelchair'), []);
  assert.deepEqual(routes()(a, [42.001, 29], 'stroller'), []);
});

test('open and share the selected mobility preference and alternative without keeping invalid walking options', () => {
  for (const preference of profiles) {
    const url = buildTransitPlannerUrl({
      origin: { name: 'A', latitude: a[0], longitude: a[1] },
      destination: { name: 'B', latitude: b[0], longitude: b[1] },
      travelMode: 'walking',
      preference,
      departureAt: new Date().toISOString(),
      selectedAlternative: 1,
    });
    const state = createPlannerState(parseTransitPlannerUrl(new URL(url, 'https://example.org').searchParams));
    assert.equal(state.preference, preference);
    assert.equal(state.requestedAlternative, 1);
    assert.equal(reducePlanner(state, { type: 'set-travel-mode', travelMode: 'bus' }).preference, preference);
  }
  assert.equal(createPlannerState({ travelMode: 'walking', preference: 'fewer-transfers' }).preference, 'fastest');
});

test('transfer windows and ranking respect the assessed walk', () => {
  const planner = mobilityPlanner(
    { origin: a, destination: b, departureAt: new Date(), travelMode: 'transit', preference: 'wheelchair' },
    'wheelchair',
    routes([...shortcuts, ...detour]),
  );
  const [plan] = planner.walking(new Date());
  const transfer = {
    kind: 'walk' as const,
    role: 'transfer' as const,
    fromStopId: 'A',
    toStopId: 'B',
    evidence: { type: 'source' as const, reference: 'test' },
    departureEpochMs: 0,
    arrivalEpochMs: 300000,
    walkingSeconds: 30,
    distanceMeters: 160,
  };
  assert.equal(planner.apply([transfer], plan), false);
  assert.equal(planner.apply([{ ...transfer, walkingSeconds: 0, distanceMeters: 0 }], plan), false);
  assert.equal(planner.apply([{ ...transfer, walkingSeconds: 220 }], plan), true);
  const other = structuredClone(plan);
  other.durationMinutes = 1;
  const leg = other.steps[0];
  assert.ok(leg.kind === 'walk' && leg.mobility);
  leg.mobility.steepMeters = 30;
  assert.ok(compareItineraries(plan, other, 'wheelchair') < 0);
  assert.ok(compareItineraries(plan, other, 'fastest') > 0);
});

test('central Istanbul detours still match the stairs, kerbs and slope overlays', async () => {
  const paths = await loadPedestrianNetwork();
  const access: AccessSnapshot = JSON.parse(readFileSync('public/terrain/istanbul-access-v2.json', 'utf8'));
  const sample = localTerrain();
  const examples: [Coordinate, Coordinate, number][] = [
    [[41.0238, 28.9736], [41.02422, 28.97396], 0],
    [[41.0221, 28.9749], [41.0257, 28.9741], 100],
    [[41.0416, 29.007], [41.0489, 29.0065], 120],
    [[40.99531, 29.05315], [40.99526, 29.05167], 80],
    [[40.9911, 29.0226], [40.9831, 29.0253], 0],
  ];
  for (const [from, to, limit] of examples)
    for (const p of profiles) {
      const routes = paths(from, to, p, true);
      assert.ok(routes.length);
      for (const { coordinates, mobility } of routes) {
        const warnings = walkWarnings(coordinates, 0, access, profileWalk(coordinates, sample));
        assert.ok(warnings.every((w) => w.kind === 'steep'));
        assert.equal(mobility.steepMeters > 0, Boolean(warnings.length));
        assert.ok(mobility.steepMeters <= limit);
        assert.equal(mobility.turns[0].start, 0);
        assert.equal(mobility.turns.at(-1)?.end, coordinates.length - 1);
        assert.ok(mobility.turns.every((t, i, turns) => !i || t.start === turns[i - 1].end));
      }
    }
});


test('both profiles cover all 39 districts and all alternatives avoid mapped steps and raised kerbs', async () => {
  const paths = await loadPedestrianNetwork();
  const sample = localTerrain();
  const access: AccessSnapshot = JSON.parse(readFileSync('public/terrain/istanbul-access-v2.json', 'utf8'));
  assert.equal(ISTANBUL_DISTRICTS.length, 39);
  for (const district of ISTANBUL_DISTRICTS) {
    const [from, to] = districtWalks[district];
    for (const preference of profiles) {
      const key = district + ' ' + preference;
      const results = paths(from, to, preference, true);
      assert.ok(results.length, key);
      for (const { coordinates, mobility } of results) {
        assert.equal(mobility.profile, preference, key);
        const profile = profileWalk(coordinates, sample);
        assert.ok(profile, key);
        const warnings = walkWarnings(coordinates, 0, access, profile);
        assert.ok(warnings.every(w => w.kind === 'steep'), key);
        assert.equal(warnings.length > 0, mobility.steepMeters > 0, key);
      }
    }
  }
});

test('the city graph never bridges the sea or substitutes an unverified walk outside the province', async () => {
  const paths = await loadPedestrianNetwork();
  for (const p of profiles) {
    assert.deepEqual(paths(districtWalks.Adalar[0], districtWalks.Kartal[0], p), []);
    // Just outside the Istanbul boundary, inside the map rectangle (Gebze).
    assert.deepEqual(paths([40.802, 29.43], [40.8025, 29.431], p), []);
  }
});

test('the original seven walks keep their endpoints and disclose every uncertain approach on both maps', async () => {
  const cases = originalSeven;
  const paths = await loadPedestrianNetwork();
  const access: AccessSnapshot = JSON.parse(readFileSync('public/terrain/istanbul-access-v2.json', 'utf8'));
  const sample = localTerrain();
  for (const [district, origin, destination] of cases) {
    for (const preference of profiles) {
      const key = district + ' ' + preference;
      const query = { origin, destination, preference, departureAt: new Date() };
      const transit = mobilityPlanner({ ...query, travelMode: 'transit' }, preference, paths);
      assert.deepEqual(transit.walking(new Date()), [], key);
      const walk = mobilityPlanner({ ...query, travelMode: 'walking' }, preference, paths);
      const results = walk.walking(new Date());
      if (district === 'Başakşehir') {
        // The direct connection would require a slip road and 70/90 km/h arterials.
        assert.deepEqual(results, [], key);
        continue;
      }
      assert.equal(results.length, 1, key);
      const itinerary = results[0];
      const leg = itinerary.steps[0];
      assert.ok(leg.kind === 'walk' && leg.mobility, key);
      assert.deepEqual(leg.mobility.turns, [], key);
      assert.equal(itinerary.metadata.approximateWalking, true, key);
      assert.ok(leg.mobility.approachMeters <= 2, key);
      const gaps = sidewalkGaps(itinerary);
      const line = leg.geometry;
      const elevation = profileWalk(line, sample);
      assert.ok(elevation, key);
      assert.deepEqual(walkWarnings(line, 0, access, elevation), [], key);
      assert.ok(gaps.length > 0 && gaps.every(g => !/D-100|Onurkent|Yanyolu/.test(g.street)), key);
      const pins = sidewalkWarnings(line, 0, gaps);
      assert.equal(pins.length, gaps.length, key);
      for (const [i, gap] of gaps.entries()) {
        assert.match(pins[i].detail, /doğrulanamadı/u);
        assert.ok(pins[i].detail.includes(gap.street));
        assert.ok(pins[i].endMeters! > pins[i].meters);
      }
      for (const profiles of [undefined, new Map([[line, elevation]])]) {
        const model = buildTransitMapModel(itinerary, null, undefined, profiles, { items: pins });
        const runs = paintedSegments(model).filter(run => run.color === sidewalkGapColor);
        assert.deepEqual(runs.map(run => run.coordinates), gaps.map(g => line.slice(g.start, g.end + 1)), key);
      }
    }
  }
});

test('Metrokent approach has its own directions, never auto-move the original start across Onurkent', async () => {
  const paths = await loadPedestrianNetwork();
  const street: Coordinate = [41.10775, 28.79447];
  const crossing: Coordinate = [41.10795, 28.80048];
  const beyza: Coordinate = [41.10954, 28.79961];
  for (const preference of profiles) {
    const walk = (origin: Coordinate, destination: Coordinate) =>
      mobilityPlanner({ origin, destination, preference, departureAt: new Date(), travelMode: 'walking' },
        preference, paths).walking(new Date());
    assert.deepEqual(walk(street, crossing), []);
    assert.deepEqual(walk(street, beyza), []);
    const [approach] = walk(crossing, beyza);
    const leg = approach.steps[0];
    assert.ok(leg.kind === 'walk' && leg.mobility);
    assert.deepEqual(sidewalkGaps(approach), []);
    assert.equal(leg.mobility.approachMeters, 0);
    assert.equal(leg.mobility.steepMeters, 0);
    assert.ok(leg.mobility.turns.some(t => t.instruction.includes('Şeyh Şamil')));
    assert.ok(leg.mobility.turns.some(t => t.instruction.includes('Fatih Göztepe')));
    assert.ok(leg.mobility.turns.at(-1)?.instruction.includes('Beyza Sokak'));
  }
});

test('a preview cannot override profile restrictions, obstacles, or a verified detour', () => {
  // Only a 20 m segment of a longer walk has no sidewalk data.
  const edges = [...shortcuts];
  edges[8] = 256;
  const points = [...xy];
  points[3] = 29000900;
  points[5] = 29001100;
  const build = (mask = 0, features: AccessSnapshot['features'] = [], extra: number[] = []) => {
    const e = [...edges, ...extra];
    e[8] |= mask;
    return pedestrianNetwork({ edges: e, names: ['Cadde', 'Yan yol'], xy: points },
      { bbox: [40, 28, 42, 30], features }, () => 0);
  };
  for (const p of profiles) {
    assert.deepEqual(build()(a, b, p), []);
    assert.ok(build()(a, b, p, false, true)[0].mobility.sidewalkGaps);
    assert.deepEqual(build(p === 'wheelchair' ? 1 : 2)(a, b, p, false, true), []);
    const kerb = { kind: 'kerb' as const, osm: 'node/1', points: [[41, 29.001] as Coordinate] };
    assert.deepEqual(build(0, [kerb])(a, b, p, false, true), []);
    const query = { origin: a, destination: b, travelMode: 'walking' as const, preference: p, departureAt: new Date() };
    const [itinerary] = mobilityPlanner(query, p, build(0, [], detour)).walking(new Date());
    assert.deepEqual(sidewalkGaps(itinerary), []);
  }
});


test('each alternative and transit leg uses only evidence for its own profile', () => {
  const data: AccessSnapshot = { bbox: [40, 28, 42, 30], features: [] };
  const graph = { xy, names: ['Kestirme', 'Yan yol'], edges: [...shortcuts, ...detour],
    reviewMasks: [0, 1, 0, 0, 0, 0] };
  const paths = reviewedNetwork(graph, data, () => 0);
  assert.equal(paths(a, b, 'stroller', true).length, 2);
  for (const [from, to] of [[a, b], [b, a]]) {
    const chair = paths(from, to, 'wheelchair', true);
    assert.equal(chair.length, 1);
    assert.ok(chair[0].coordinates.some(([lat]) => lat > 41));
    assert.ok(chair[0].mobility.turns.length);
  }
  const incomplete = reviewedNetwork({ ...graph, edges: shortcuts, reviewMasks: [0, 3, 0] }, data, () => 0);
  for (const p of profiles) {
    const query = { origin: a, destination: b, departureAt: new Date(), travelMode: 'transit' as const, preference: p };
    const planner = mobilityPlanner(query, p, incomplete);
    assert.deepEqual(planner.walking(new Date()), []);
    for (const role of ['access', 'egress'] as const) {
      const [latitude, longitude] = role === 'access' ? b : a;
      const stop = { stopId: 's', stopCode: null, name: 'Aktarma', latitude, longitude };
      const nearby = [{ stop, distanceMeters: 168 }];
      assert.deepEqual(planner.stops(nearby, role), []);
    }
    const [walk] = mobilityPlanner({ ...query, travelMode: 'walking' }, p, incomplete).walking(new Date());
    assert.equal(sidewalkGaps(walk).length, 1);
    assert.ok(walk.steps[0].kind === 'walk' && !walk.steps[0].mobility?.turns.length);
    assert.equal(planner.apply([{ kind: 'walk', role: 'transfer', fromStopId: 'A', toStopId: 'B',
      evidence: { type: 'source', reference: 'test' }, departureEpochMs: 0, arrivalEpochMs: 500000,
      walkingSeconds: 500, distanceMeters: 168 }], walk), false);
  }
});


test('a detour with fewer unknown metres stays a preview and has no turn cues', () => {
  const data: AccessSnapshot = { bbox: [40, 28, 42, 30], features: [] };
  const points = xy.slice();
  points[8] = points[10] = 41000200;
  const graph = { xy: points, names: ['Ortak', 'Yan yol'], edges: [...shortcuts, ...detour],
    reviewMasks: [3, 3, 0, 0, 0, 0] };
  const paths = reviewedNetwork(graph, data, () => 0);
  for (const p of profiles) {
    assert.deepEqual(paths(a, b, p, true), []);
    const [candidate] = paths(a, b, p, false, true);
    assert.ok(candidate.coordinates.some(([lat]) => lat > 41));
    assert.equal(candidate.mobility.sidewalkGaps?.length, 1);
    assert.ok(candidate.mobility.sidewalkGaps![0].meters < 40);
    assert.equal(candidate.mobility.turns.length, 0);
  }
});
