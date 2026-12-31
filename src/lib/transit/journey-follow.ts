import type { Coordinate, TransitStopReference } from './contracts.ts';
import type { LiveJourneyPosition as Fix } from './live-journey.ts';
import {
  advanceJourney,
  type buildTransitJourney,
  type JourneyProgress,
  isJourneyPositionReliable,
  trackJourneyPosition,
} from './journey.ts';
import { haversineDistanceMeters as distance } from './distance.ts';

type Stages = ReturnType<typeof buildTransitJourney>;
type Stage = Stages[number];
type Sample = { position: Fix; index: number; along: number };
export type JourneyTracking = { progress: JourneyProgress; sample?: Sample };
export type FollowTarget = {
  label: 'Biniş durağı' | 'Sıradaki durak' | 'İniş durağı' | 'Hedef' | 'Sonraki adım';
  name: string;
  coordinate: Coordinate;
  near?: string;
  meters?: number;
};
const coord = (p: Fix): Coordinate => [p.latitude, p.longitude];
export function freshPosition(fix: Fix, now: number) {
  const age = now - fix.recordedAt;
  return age >= -2000 && age <= 30000 && isJourneyPositionReliable(fix);
}

// Reject impossible jumps before moving either the camera or the trip.
export function plausibleFix(previous: Fix | null, fix: Fix) {
  if (!previous) return true;
  const seconds = (fix.recordedAt - previous.recordedAt) / 1000;
  return seconds > 0 && (seconds >= 30 ||
    distance(coord(fix), coord(previous)) <= 45 * seconds + previous.accuracy + fix.accuracy);
}

// Project fixes onto ordered stop pairs. Never use a crossing or a return on
// the same road to jump ahead in the itinerary.
function locate(stops: readonly (TransitStopReference | Coordinate)[], fix: Fix) {
  const here = coord(fix);
  const scale = 111195;
  const lngScale = scale * Math.cos((fix.latitude * Math.PI) / 180);
  let along = 0,
    best = Infinity,
    index = 0,
    at = 0,
    competing = Infinity;
  for (let i = 0; i + 1 < stops.length; i++) {
    const start = stops[i], end = stops[i + 1];
    const a = 'coordinate' in start ? start.coordinate : start;
    const b = 'coordinate' in end ? end.coordinate : end;
    const x = (b[1] - a[1]) * lngScale,
      y = (b[0] - a[0]) * scale;
    const px = (here[1] - a[1]) * lngScale,
      py = (here[0] - a[0]) * scale;
    const length = Math.hypot(x, y);
    if (length < 1) continue;
    const t = Math.max(0, Math.min(1, (x * px + y * py) / (length * length)));
    const error = Math.hypot(px - x * t, py - y * t);
    const meters = along + length * t;
    if (error < best) {
      if (meters - at > 70) competing = Math.min(best, competing);
      best = error;
      index = i;
      at = meters;
    } else if (meters - at > 70) competing = Math.min(competing, error);
    along += length;
  }
  if (best > Math.max(45, fix.accuracy * 1.5) || competing - best <= fix.accuracy * 1.5) return;
  return { index, along: at, position: fix };
}

export function followJourney(
  stages: Stages,
  state: JourneyTracking,
  fix: Fix,
  trackingStops?: readonly TransitStopReference[],
  needsReroute = false,
): JourneyTracking {
  const { progress, sample } = state;
  const stage = stages[progress.stageIndex];
  if (!stage || !isJourneyPositionReliable(fix)) return state;
  if (stage.kind === 'walk') {
    const next = trackJourneyPosition(stages, progress, fix);
    const board = stages[next.stageIndex];
    if (board?.kind !== 'board' || distance(coord(fix), board.ride.board.coordinate) > 85) {
      return { progress: next };
    }
    const { stops, geometryQuality, geometry } = board.ride;
    const path = stops && stops.length >= 2 ? stops : geometryQuality === 'exact' ? geometry : undefined;
    return { progress: next, sample: path ? locate(path, fix) : undefined };
  }
  const { ride } = stage;
  const stops = trackingStops ?? ride.stops;
  // A provider may only return endpoints. Use the geometry for direction
  // without treating the polyline's vertices as intermediate stops.
  const hasStops = stops && stops.length >= 2;
  const current = hasStops ? locate(stops, fix)
    : stage.kind === 'board' && ride.geometryQuality === 'exact' ? locate(ride.geometry, fix) : undefined;
  const elapsed = sample ? (fix.recordedAt - sample.position.recordedAt) / 1000 : 0;
  if (sample && elapsed <= 0) return state;
  if (
    sample &&
    elapsed < 45 &&
    distance(coord(fix), coord(sample.position)) > elapsed * 45 + fix.accuracy + sample.position.accuracy
  )
    return state;
  let next = progress;
  if (stage.kind === 'board') {
    // Proximity alone also describes somebody waiting. Require motion in
    // the planned direction at vehicle speed, using distinct, fresh fixes.
    if (!current) return { progress };
    const atBoard = distance(coord(fix), ride.board.coordinate) <= 85;
    if (!sample || elapsed > 45) return { progress, sample: atBoard ? current : undefined };
    const moved = current.along - sample.along;
    if (
      elapsed < 4 ||
      moved < Math.max(65, 2 * (fix.accuracy + sample.position.accuracy)) ||
      moved / elapsed < 3
    ) {
      const reset = elapsed > 25 || moved < -25;
      return { progress, sample: reset ? (atBoard ? current : undefined) : sample };
    }
    next = advanceJourney(stages, progress, 'next');
  }
  if (hasStops) next = trackJourneyPosition(stages, next, fix, stops);
  else if (distance(coord(fix), ride.alight.coordinate) + fix.accuracy <= 45) {
    next = { ...next, rideStopIndex: ride.stopCount };
  }
  if (
    hasStops &&
    current &&
    current.index > next.rideStopIndex &&
    sample &&
    elapsed <= 45 &&
    current.along > sample.along &&
    distance(coord(fix), stops[current.index].coordinate) > fix.accuracy
  ) {
    next = { ...next, rideStopIndex: current.index };
  }
  // At a transfer, a stopped bus is not proof the rider got off. For a
  // walking transfer require arrival, then movement toward the walk target.
  const walk = stages[progress.stageIndex + 1];
  if (
    stage.kind === 'ride' &&
    !needsReroute &&
    progress.rideStopIndex === stage.ride.stopCount &&
    next.rideStopIndex === progress.rideStopIndex &&
    walk?.kind === 'walk' &&
    walk.target &&
    sample &&
    elapsed >= 4 &&
    elapsed <= 45
  ) {
    const here = coord(fix),
      from = coord(sample.position);
    const moved = distance(here, from);
    const toward = distance(from, walk.target) - distance(here, walk.target);
    const beyond = stops?.[stage.ride.stopCount + 1];
    const walkingAway =
      !beyond || distance(from, beyond.coordinate) - distance(here, beyond.coordinate) < moved * 0.65;
    if (
      walkingAway &&
      moved / elapsed <= 2.6 &&
      toward > Math.max(15, fix.accuracy + sample.position.accuracy, moved * 0.7) &&
      distance(here, stage.ride.alight.coordinate) > 30
    ) {
      return { progress: advanceJourney(stages, next, 'next') };
    }
  }
  // Keep an anchor long enough to observe walking even at one fix per second.
  const arrived = stage.kind === 'ride' && next.rideStopIndex === stage.ride.stopCount;
  if (arrived) {
    const keep = sample && progress.rideStopIndex === next.rideStopIndex && elapsed < 40;
    return {
      progress: next,
      sample: keep ? sample : { position: fix, index: next.rideStopIndex, along: current?.along ?? 0 },
    };
  }
  return { progress: next, sample: current };
}

export function followTarget(
  stage: Stage | undefined,
  progress: JourneyProgress,
  fix: Fix | null,
): FollowTarget | undefined {
  if (!stage) return;
  const make = (
    label: FollowTarget['label'],
    name: string,
    coordinate: Coordinate,
    near?: string,
  ): FollowTarget => ({
    label,
    name,
    coordinate,
    near,
    meters: fix ? Math.round(distance(coord(fix), coordinate)) : undefined,
  });
  if (stage.kind === 'walk') {
    const board = stage.nextRide?.board;
    if (board) return make('Biniş durağı', board.name, board.coordinate);
    if (stage.target) return make('Hedef', stage.targetName || 'Varış noktası', stage.target);
    return;
  }
  const { ride } = stage;
  if (stage.kind === 'board') return make('Biniş durağı', ride.board.name, ride.board.coordinate);
  const i = progress.rideStopIndex;
  if (i > ride.stopCount) return;
  const stop = ride.stops?.[i];
  const near = fix && stop && distance(coord(fix), stop.coordinate) <= 55 ? stop.name : undefined;
  const next = ride.stops?.[i + 1];
  return next && i + 1 < ride.stopCount
    ? make('Sıradaki durak', next.name, next.coordinate, near)
    : make('İniş durağı', ride.alight.name, ride.alight.coordinate, near);
}
