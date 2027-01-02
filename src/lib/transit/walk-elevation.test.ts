import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Coordinate, TransitItinerary } from './contracts.ts';
import { getTransitCoverageNotice } from './presentation.ts';
import { buildTransitMapModel, paintedSegments } from './map-model.ts';
import { coloredWalk, profileWalk, slopeBands, slopeColor } from './walk-elevation.ts';
import { hasTerrain, terrainBlocks, terrainGrid, terrainPath, terrainSampler, terrainView } from './walk-terrain.ts';

const line: Coordinate[] = [[41, 29], [41.001, 29], [41.001, 29.004], [41.003, 29.004]];
const sample = ([lat, lng]: Coordinate) => (lat - 41) * 13000 + (lng - 29) * 1000;

test('the legend uses the same boundaries uphill and downhill', () => {
  for (const sign of [1, -1]) {
    assert.deepEqual([0, 2.99, 3, 5.99, 6, 9.99, 10, 18].map(n => slopeColor(sign * n)),
      slopeBands.flatMap(band => [band.color, band.color]));
  }
});

test('rise and descent reverse on the same walk, retaining bends and the ends of colour runs', () => {
  const up = profileWalk(line, sample)!;
  const down = profileWalk([...line].reverse(), sample)!;
  assert.ok(Math.abs(up.gain - down.loss) < 0.01);
  assert.ok(up.gain > 40 && up.loss === 0 && down.gain === 0);
  const parts = coloredWalk(line, up);
  assert.ok(parts.length >= 3);
  for (const vertex of line) assert.ok(parts.some(p => p.coordinates.includes(vertex)));
  for (let i = 1; i < parts.length; i++) {
    assert.deepEqual(parts[i].coordinates[0], parts[i - 1].coordinates.at(-1));
    assert.notEqual(parts[i].color, parts[i - 1].color);
  }
});

test('sample inside long straight edges and ignore duplicate coordinates', () => {
  const straight = [line[0], line[0], line[3], line[3]];
  const hill = profileWalk(straight, ([lat]) => Math.max(0, lat - 41.0015) * 24000)!;
  const runs = coloredWalk(straight, hill);
  assert.equal(runs[0].color, slopeColor(0));
  assert.equal(runs.at(-1)?.color, slopeColor(15));
  assert.equal(runs.at(-1)?.coordinates.at(-1), line[3]);
  assert.equal(hill.samples.at(-1)?.meters, hill.length);
});

test('short, missing or invalid data never suggests flat ground', () => {
  assert.equal(profileWalk([line[0], [41.0001, 29]], sample), undefined);
  assert.equal(profileWalk(line, ([lat]) => lat >= 41.001 ? undefined : 10), undefined);
  assert.equal(profileWalk(line, () => NaN), undefined);
  assert.throws(() => terrainView(new Uint8Array(4)));
  assert.equal(hasTerrain([39.9334, 32.8597]), false);
});

test('the bundled terrain covers Beşiktaş, Galata and Kadıköy, with no extrapolation', () => {
  const tiles = new Map<number, DataView>();
  const lookup = terrainSampler(block => tiles.get(block));
  const routes: Coordinate[][] = [
    [[41.0416, 29.007], [41.0489, 29.0065]],
    [[41.0221, 28.9749], [41.0257, 28.9741]],
    [[40.9911, 29.0226], [40.9831, 29.0253]],
  ];
  for (const id of terrainBlocks(routes)) tiles.set(id, terrainView(gunzipSync(readFileSync('public' + terrainPath(id)))));
  for (const path of routes) assert.ok(profileWalk(path, lookup));
  assert.ok(profileWalk(routes[1], lookup)!.gain > 25);
  assert.equal(lookup([41, 30]), undefined); // unrequested block
  assert.equal(lookup([39, 32]), undefined); // outside Istanbul
});

test('all adjacent blocks share their last row and column, including the four-way corners', () => {
  const { rows, columns, side } = terrainGrid;
  const stride = (side + 1) * 2;
  let previous: Buffer[] = [];
  for (let y = 0; y < rows; y++) {
    const row: Buffer[] = [];
    for (let x = 0; x < columns; x++) {
      const data = gunzipSync(readFileSync('public' + terrainPath(y * columns + x)));
      terrainView(data);
      if (y) assert.deepEqual(data.subarray(0, stride), previous[x].subarray(side * stride));
      if (x) for (let i = 0; i <= side; i++)
        assert.equal(data.readInt16LE(i * stride), row[x - 1].readInt16LE(i * stride + side * 2));
      row.push(data);
    }
    previous = row;
  }
});

test('colours affect only exact walks, preserve turn indices and leave the past grey', () => {
  const walk = { kind: 'walk', mode: 'walking', geometry: line, geometryQuality: 'exact', departureTime: '10:00',
    arrivalTime: '10:10', distanceMeters: 600, durationMinutes: 10 } as const;
  const trip: TransitItinerary = { steps: [walk, { ...walk, geometryQuality: 'approximate' }],
    departureTime: '10:00', arrivalTime: '10:20', walkingMinutes: 20, durationMinutes: 20, keyPoints: [], transferCount: 0,
    metadata: { serviceDate: '2027-01-01', dataVersion: 'test', approximateWalking: true,
      geometryQuality: 'approximate', generatedAt: '2027-01-01T07:00:00Z' } };
  assert.equal(getTransitCoverageNotice(trip), null);
  const profiles = new Map([[line, profileWalk(line, sample)!]]);
  const turn = { start: 1, end: 2, instruction: 'Sağa dön', meters: 300 };
  const model = buildTransitMapModel(trip, 0, turn, profiles);
  const parts = paintedSegments(model);
  assert.deepEqual(model.bounds, buildTransitMapModel(trip, 0, turn).bounds);
  assert.equal(parts[0].color, '#788599');
  assert.equal(parts.at(-1)?.color, '#2467c4');
  const current = parts.filter(p => p.highlighted);
  assert.deepEqual(current[0].coordinates[0], line[1]);
  assert.deepEqual(current.at(-1)?.coordinates.at(-1), line[2]);
  assert.ok(current.every(p => p.dotted));
});
