import assert from 'node:assert/strict';
import test from 'node:test';
import type { Coordinate, TransitItinerary, TransitLeg, TransitStopReference } from './contracts.ts';
import {
  advanceJourney, buildTransitJourney, describeJourneyStage, initialJourneyProgress,
  isJourneyPositionReliable, trackJourneyPosition,
} from './journey.ts';

const stops: [TransitStopReference, TransitStopReference, TransitStopReference, TransitStopReference] = [
  { stopId: 'board', name: 'Başlangıç Durağı', coordinate: [41.001, 29] },
  { stopId: 'first', name: 'Birinci Durak', coordinate: [41.002, 29] },
  { stopId: 'second', name: 'İkinci Durak', coordinate: [41.003, 29] },
  { stopId: 'alight', name: 'Aktarma Durağı', coordinate: [41.004, 29] },
];

const ride: Extract<TransitLeg, { kind: 'ride' }> = {
  kind: 'ride', mode: 'bus', lineCode: '98MB', color: '#f59e0b', stopCount: 3, stops,
  board: { ...stops[0], role: 'board', code: '101' }, alight: { ...stops[3], role: 'alight', code: '104' },
  headsign: 'Bakırköy',
  durationMinutes: 7, distanceMeters: 335, departureTime: '08:00', arrivalTime: '08:07',
  geometry: stops.map((stop) => stop.coordinate), geometryQuality: 'exact',
};

const origin: Coordinate = [41, 29];
const destination: Coordinate = [41.005, 29];

function walking(from: Coordinate, to: Coordinate): TransitLeg {
  return {
    kind: 'walk', mode: 'walking', geometry: [from, to], geometryQuality: 'exact',
    durationMinutes: 2, distanceMeters: 110, departureTime: '08:07', arrivalTime: '08:09',
  };
}

function makeItinerary(steps: TransitLeg[]): TransitItinerary {
  return {
    steps, durationMinutes: 11, walkingMinutes: 4, transferCount: 0,
    departureTime: '07:58', arrivalTime: '08:09',
    keyPoints: [{ role: 'origin', name: 'Başlangıç', coordinate: origin }, { role: 'destination', name: '212 Outlet', coordinate: destination }],
    metadata: { dataVersion: 'fixture', generatedAt: '2026-12-02T04:58:00Z', serviceDate: '2026-12-02', approximateWalking: false, geometryQuality: 'exact' },
  };
}

function fix([latitude, longitude]: Coordinate, accuracy = 8) {
  return { latitude, longitude, accuracy };
}

test('walking advances near the intended stop, then boarding, alighting and transfer require confirmation', () => {
  const nextRide: typeof ride = {
    ...ride, lineCode: 'M1B', mode: 'metro', headsign: 'Kirazlı',
    board: { ...ride.board, name: 'Metro biniş durağı', code: '201' },
    alight: { ...ride.alight, name: 'Metro iniş durağı', code: '204' },
  };
  const stages = buildTransitJourney(makeItinerary([
    walking(origin, ride.board.coordinate), ride, walking(ride.alight.coordinate, nextRide.board.coordinate),
    nextRide, walking(nextRide.alight.coordinate, destination),
  ]));
  let progress = initialJourneyProgress;
  assert.equal(describeJourneyStage(stages, progress).title, 'Biniş durağına yürü');
  assert.equal(describeJourneyStage(stages, progress).boarding?.board.code, '101');
  assert.strictEqual(trackJourneyPosition(stages, progress, fix(origin)), progress);
  progress = trackJourneyPosition(stages, progress, fix(ride.board.coordinate));
  assert.equal(describeJourneyStage(stages, progress).title, '98MB hattına bin');
  assert.equal(describeJourneyStage(stages, progress).boarding?.headsign, 'Bakırköy');
  assert.strictEqual(trackJourneyPosition(stages, progress, fix(ride.alight.coordinate)), progress);

  progress = advanceJourney(stages, progress, 'next');
  assert.equal(describeJourneyStage(stages, progress).title, '3 durak sonra in');
  assert.equal(describeJourneyStage(stages, progress).boarding?.alight.code, '104');
  progress = trackJourneyPosition(stages, progress, fix(stops[2].coordinate));
  assert.equal(describeJourneyStage(stages, progress).title, 'Sonraki durakta in');
  assert.equal(describeJourneyStage(stages, progress).boarding?.stopCount, 3);
  assert.strictEqual(trackJourneyPosition(stages, progress, fix(stops[1].coordinate)), progress);
  progress = trackJourneyPosition(stages, progress, fix(ride.alight.coordinate));
  assert.equal(describeJourneyStage(stages, progress).title, 'İniş durağına yaklaştın');
  assert.equal(describeJourneyStage(stages, progress).advanceLabel, 'İndim');

  progress = advanceJourney(stages, progress, 'next');
  assert.equal(describeJourneyStage(stages, progress).title, 'Aktarma durağına yürü');
  assert.equal(describeJourneyStage(stages, progress).boarding?.board.code, '201');
  progress = trackJourneyPosition(stages, progress, fix(nextRide.board.coordinate));
  const transfer = describeJourneyStage(stages, progress);
  assert.equal(transfer.title, 'M1B hattına aktarma yap');
  assert.equal(transfer.stepIndex, 3);
  assert.equal(transfer.boarding?.headsign, 'Kirazlı');
  assert.equal(transfer.boarding?.alight.name, 'Metro iniş durağı');
});

test('poor or ambiguous fixes preserve progress, including a loop to a co-located stop', () => {
  const loopRide: typeof ride = { ...ride, stops: [stops[0], stops[1], { ...stops[2], coordinate: stops[0].coordinate }, stops[3]] };
  const stages = buildTransitJourney(makeItinerary([loopRide]));
  const progress = advanceJourney(stages, initialJourneyProgress, 'next');
  assert.equal(isJourneyPositionReliable(fix(stops[1].coordinate, 65)), false);
  assert.strictEqual(trackJourneyPosition(stages, progress, fix(stops[1].coordinate, 65)), progress);
  assert.strictEqual(trackJourneyPosition(stages, progress, fix(stops[0].coordinate)), progress);
  assert.strictEqual(trackJourneyPosition(stages, progress, fix([41.0015, 29], 10)), progress);
  assert.equal(trackJourneyPosition(stages, progress, fix(stops[1].coordinate)).rideStopIndex, 1);
});

test('existing routes without stop coordinates support manual guidance and completion', () => {
  const legacyRide = { ...ride };
  delete legacyRide.stops;
  delete legacyRide.headsign;
  const stages = buildTransitJourney(makeItinerary([legacyRide, walking(ride.alight.coordinate, destination)]));
  const riding = advanceJourney(stages, initialJourneyProgress, 'next');
  assert.equal(describeJourneyStage(stages, riding).title, 'İniş durağında in');
  assert.equal(describeJourneyStage(stages, riding).boarding?.stopCount, 3);
  assert.equal(describeJourneyStage(stages, riding).boarding?.headsign, undefined);
  assert.strictEqual(trackJourneyPosition(stages, riding, fix(ride.alight.coordinate)), riding);
  const walkingToDestination = advanceJourney(stages, riding, 'next');
  assert.equal(describeJourneyStage(stages, walkingToDestination).detail, '212 Outlet · 2 dk yürüyüş');
  assert.equal(describeJourneyStage(stages, walkingToDestination).boarding, undefined);
  const complete = advanceJourney(stages, walkingToDestination, 'next');
  assert.equal(describeJourneyStage(stages, complete).complete, true);
  assert.equal(describeJourneyStage(stages, complete).stepIndex, null);
  assert.deepEqual(advanceJourney(stages, complete, 'back'), walkingToDestination);
});
