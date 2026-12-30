import assert from 'node:assert/strict';
import test from 'node:test';
import type { Coordinate, TransitItinerary, TransitLeg, TransitStopReference } from './contracts.ts';
import {
  advanceJourney, buildTransitJourney, describeJourneyStage, initialJourneyProgress,
  isJourneyPositionReliable, trackJourneyPosition,
} from './journey.ts';
import { followJourney, followTarget, freshPosition } from './journey-follow.ts';
import { getJourneyAlightingChoices, joinRemainingJourney, replaceJourneyAlighting } from './journey-alighting.ts';
import { buildTransitMapModel } from './map-model.ts';
import { createLiveJourneySnapshot } from './live-journey-snapshot.ts';
import { parseLiveJourneySnapshot } from './live-journey.ts';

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

test('live sharing publishes only the current line, current fix and remaining route', () => {
  const itinerary = makeItinerary([walking(origin, ride.board.coordinate), ride, walking(ride.alight.coordinate, destination)]);
  const receivedAt = Date.parse('2026-12-02T05:04:00Z');
  const position = { ...fix(stops[2].coordinate), recordedAt: receivedAt };
  const snapshot = createLiveJourneySnapshot(itinerary, {
    stage: 'ride', stepIndex: 1, rideStopIndex: 2, title: 'Sonraki durakta in', position,
  });
  assert.equal(snapshot.currentLine, '98MB');
  assert.equal(snapshot.remainingStops, 1);
  assert.deepEqual(snapshot.steps.map(({ kind }) => kind), ['ride', 'walk']);
  assert.deepEqual(snapshot.steps[0].geometry, [stops[2].coordinate, stops[3].coordinate]);
  assert.deepEqual(snapshot.position, position);
  assert.equal(snapshot.destination?.name, '212 Outlet');
  assert.equal(parseLiveJourneySnapshot({ ...snapshot, position: { ...position, recordedAt: Number.MAX_SAFE_INTEGER } })?.position, null);
});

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

const nextStop: TransitStopReference = { stopId: 'after', name: 'Sonraki Durak', coordinate: [41.0045, 29] };
const adjustableRide: typeof ride = {
  ...ride,
  alightingOptions: {
    previous: { point: { ...stops[2], role: 'alight', code: '103' }, arrivalAt: '2026-12-02T05:05:00Z', durationMinutes: 5 },
    next: { point: { ...nextStop, role: 'alight', code: '105' }, arrivalAt: '2026-12-02T05:09:00Z', durationMinutes: 9 },
  },
};

test('offers only validated neighboring targets and hides choices once the target is behind the rider', () => {
  assert.deepEqual(getJourneyAlightingChoices(adjustableRide, 1), {
    previous: { name: 'İkinci Durak', target: 'previous' }, next: { name: 'Sonraki Durak', target: 'next' },
  });
  assert.equal(getJourneyAlightingChoices(adjustableRide, 3).previous, undefined);
  assert.equal(getJourneyAlightingChoices(adjustableRide, 2, 'previous').next?.target, 'original');
  assert.equal(getJourneyAlightingChoices(adjustableRide, 3, 'next').previous?.target, 'original');
  assert.deepEqual(getJourneyAlightingChoices(adjustableRide, 4, 'next'), {});
  assert.deepEqual(getJourneyAlightingChoices(ride, 0), {});
});

test('moves the map marker, stop count and final walk while keeping the same journey stage and position', () => {
  const original = makeItinerary([walking(origin, ride.board.coordinate), adjustableRide, walking(ride.alight.coordinate, destination)]);
  const baseStages = buildTransitJourney(original);
  const progress = { stageIndex: 2, rideStopIndex: 1 };
  assert.equal(describeJourneyStage(baseStages, progress).title, '2 durak sonra in');
  for (const [direction, expectedCount, coordinate, code] of [
    ['previous', 2, stops[2].coordinate, '103'], ['next', 4, nextStop.coordinate, '105'],
  ] as const) {
    const result = replaceJourneyAlighting(original, 1, direction);
    assert.ok(result);
    const stages = buildTransitJourney(result.itinerary);
    const description = describeJourneyStage(stages, progress);
    assert.equal(description.stepIndex, 1);
    assert.equal(description.boarding?.stopCount, expectedCount);
    assert.equal(description.boarding?.alight.code, code);
    assert.deepEqual(result.itinerary.steps[2].geometry, [coordinate, destination]);
    assert.equal(result.itinerary.steps[2].geometryQuality, 'approximate');
    const marker = buildTransitMapModel(result.itinerary, 1).markers.find((item) => item.points.some(({ role }) => role === 'alight'));
    assert.deepEqual(marker?.coordinate, coordinate);
    assert.equal(describeJourneyStage(stages, advanceJourney(stages, progress, 'next')).title, 'Hedefe yürü');
  }
  assert.equal(adjustableRide.alight.code, '104');
});

test('does not keep a stale transfer after changing its arrival, and resumes from the replacement route', () => {
  const staleRide = { ...ride, lineCode: '76D' };
  const original = makeItinerary([adjustableRide, walking(ride.alight.coordinate, staleRide.board.coordinate), staleRide,
    walking(staleRide.alight.coordinate, destination)]);
  const result = replaceJourneyAlighting(original, 0, 'next');
  assert.ok(result);
  assert.equal(result.change.needsReroute, true);
  assert.equal(result.itinerary.steps.length, 1);
  const remaining = makeItinerary([walking(nextStop.coordinate, destination)]);
  const joined = joinRemainingJourney(result.itinerary, 0, remaining);
  const stages = buildTransitJourney(joined);
  assert.equal(describeJourneyStage(stages, { stageIndex: 2, rideStopIndex: 0 }).title, 'Hedefe yürü');
  assert.deepEqual(joined.steps[1].geometry, [nextStop.coordinate, destination]);
  assert.deepEqual(joined.keyPoints.at(-1)?.coordinate, destination);
});

test('monotonically tracks the original ride stops after an earlier target was selected', () => {
  const result = replaceJourneyAlighting(makeItinerary([adjustableRide]), 0, 'previous');
  assert.ok(result);
  const stages = buildTransitJourney(result.itinerary);
  const progress = { stageIndex: 1, rideStopIndex: 2 };
  const laterFix = trackJourneyPosition(stages, progress, fix(stops[3].coordinate), [...stops, nextStop]);
  assert.equal(laterFix.rideStopIndex, 3);
  assert.equal(describeJourneyStage(stages, laterFix).title, 'Planlanan iniş durağını geçtin');
  assert.equal(describeJourneyStage(stages, laterFix).advanceDisabled, true);
  assert.strictEqual(trackJourneyPosition(stages, laterFix, fix(stops[2].coordinate), [...stops, nextStop]), laterFix);
});


const gps = (coordinate: Coordinate, seconds: number, accuracy = 7) => ({
  ...fix(coordinate, accuracy), recordedAt: 1_000_000 + seconds * 1_000,
});

test('boarding needs motion along the line and next-stop guidance follows the selected itinerary', () => {
  const stages = buildTransitJourney(makeItinerary([walking(origin, ride.board.coordinate), ride]));
  const waiting = followJourney(stages, {progress:initialJourneyProgress}, gps(ride.board.coordinate, 0));
  assert.equal(waiting.progress.stageIndex, 1);
  for (const sample of [gps(ride.board.coordinate, 10), gps([41.0012,29], 15),
    gps([41.002, 29.01], 20), gps(stops[1].coordinate, 20, 91), gps(stops[1].coordinate, 0)]) {
    assert.equal(followJourney(stages, waiting, sample).progress.stageIndex, 1);
  }
  const riding = followJourney(stages, waiting, gps(stops[1].coordinate, 13));
  assert.deepEqual(riding.progress, {stageIndex:2, rideStopIndex:1});
  const target = followTarget(stages[2], riding.progress, gps(stops[1].coordinate, 13));
  assert.equal(target?.label,'Sıradaki durak');
  assert.equal(target?.name, stops[2].name);
  assert.equal(target?.near, stops[1].name);
  const next = followJourney(stages, riding, gps(stops[2].coordinate, 25));
  assert.equal(followTarget(stages[2], next.progress, null)?.label,'İniş durağı');
  assert.equal(followJourney(stages, next, gps(stops[1].coordinate, 31)).progress.rideStopIndex, 2);
});

test('a stopped vehicle is not an exit and stale GPS data cannot be used as a live location', () => {
  const stages = buildTransitJourney(makeItinerary([ride, walking(ride.alight.coordinate, destination)]));
  const arrival = gps(ride.alight.coordinate, 0);
  const atStop = followJourney(stages, {progress:{stageIndex:1,rideStopIndex:2}}, arrival);
  assert.equal(freshPosition(arrival,arrival.recordedAt+31000),false);
  assert.equal(freshPosition(arrival,arrival.recordedAt+1000),true);
  assert.equal(freshPosition(gps(ride.alight.coordinate,0,70),arrival.recordedAt),false);
  assert.equal(followJourney(stages,atStop,gps(ride.alight.coordinate,20)).progress.stageIndex,1);
  assert.equal(followJourney(stages,atStop,gps([41.0044,29],28)).progress.stageIndex,2);
  assert.equal(followJourney(stages,atStop,gps([41.0044,29],28),undefined,true).progress.stageIndex,1);
  assert.equal(followJourney(stages,atStop,gps(destination,6)).progress.stageIndex,1);
});

test('an unobserved stop can be inferred between two ordered fixes but not at an ambiguous return', () => {
  const stages = buildTransitJourney(makeItinerary([ride]));
  const first = followJourney(stages, {progress:{stageIndex:1,rideStopIndex:0}}, gps([41.00115,29],0));
  const second = followJourney(stages,first,gps([41.0025,29],20));
  assert.equal(second.progress.rideStopIndex,1);
  const loop = buildTransitJourney(makeItinerary([{...ride,stops:[stops[0],stops[1],stops[2],stops[0]]}]));
  const point = followJourney(loop,{progress:initialJourneyProgress},gps(stops[0].coordinate,0));
  assert.equal(followJourney(loop,point,gps(stops[1].coordinate,15)).progress.stageIndex,0);
});
