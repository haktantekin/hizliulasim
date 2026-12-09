import type { Coordinate, TransitItinerary, TransitLeg } from './contracts.ts';
import { haversineDistanceMeters } from './distance.ts';
import { maxLiveJourneyGeometryPoints, type LiveJourneyLeg, type LiveJourneyPoint,
  type LiveJourneyPosition, type LiveJourneySnapshot } from './live-journey.ts';

interface JourneyShareProgress {
  stage: LiveJourneySnapshot['stage'];
  stepIndex: number;
  rideStopIndex: number;
  title: string;
  detail?: string;
  nextLine?: string;
  destination?: LiveJourneyPoint;
  position: LiveJourneyPosition | null;
}

function shareCoordinate([latitude, longitude]: Coordinate): Coordinate {
  return [Number(latitude.toFixed(5)), Number(longitude.toFixed(5))];
}

function sharePoint({ name, coordinate, code }: LiveJourneyPoint): LiveJourneyPoint {
  return { name: name.slice(0, 180), coordinate: shareCoordinate(coordinate), code: code?.slice(0, 32) };
}

function remainingGeometry(geometry: Coordinate[], location: Coordinate): Coordinate[] {
  const longitudeScale = Math.cos(location[0] * Math.PI / 180);
  let best: { point: Coordinate; index: number; distance: number } | undefined;
  for (let index = 1; index < geometry.length; index++) {
    const start = geometry[index - 1];
    const end = geometry[index];
    const latitude = end[0] - start[0];
    const longitude = (end[1] - start[1]) * longitudeScale;
    const length = latitude ** 2 + longitude ** 2;
    if (length === 0) continue;
    const projection = ((location[0] - start[0]) * latitude + (location[1] - start[1]) * longitudeScale * longitude) / length;
    const fraction = Math.max(0, Math.min(1, projection));
    const point: Coordinate = [start[0] + latitude * fraction, start[1] + (end[1] - start[1]) * fraction];
    const distance = haversineDistanceMeters(location, point);
    // Keep the earlier match when a route loops through the same place.
    if (!best || distance + 1 < best.distance) best = { point, index, distance };
  }
  if (!best || best.distance > 120) return geometry;
  const remaining = geometry.slice(best.index);
  return haversineDistanceMeters(best.point, remaining[0]) < 0.5 ? remaining : [best.point, ...remaining];
}

function simplifyGeometry(geometry: Coordinate[]): Coordinate[] {
  if (geometry.length <= maxLiveJourneyGeometryPoints) return geometry.map(shareCoordinate);
  return Array.from({ length: maxLiveJourneyGeometryPoints }, (_, index) =>
    shareCoordinate(geometry[Math.round(index * (geometry.length - 1) / (maxLiveJourneyGeometryPoints - 1))]));
}

function shareLeg(step: TransitLeg, location?: Coordinate, rideStopIndex = 0): LiveJourneyLeg {
  const currentStop = step.kind === 'ride' && rideStopIndex > 0
    ? step.stops?.at(Math.min(rideStopIndex, step.stopCount)) : undefined;
  const cursor = currentStop?.coordinate ?? location;
  const geometry = cursor ? remainingGeometry(step.geometry, cursor) : step.geometry;
  if (step.kind === 'walk') {
    return { kind: 'walk', mode: 'walking', geometry: simplifyGeometry(geometry), durationMinutes: step.durationMinutes };
  }

  const remainingStops = Math.max(0, step.stopCount - rideStopIndex);
  const durationMinutes = currentStop && step.stopCount > 0
    ? Math.ceil(step.durationMinutes * remainingStops / step.stopCount) : step.durationMinutes;
  return {
    kind: 'ride', mode: step.mode, geometry: simplifyGeometry(geometry), durationMinutes,
    lineCode: step.lineCode.slice(0, 32), headsign: step.headsign?.slice(0, 180),
    board: sharePoint(currentStop ?? step.board), alight: sharePoint(step.alight),
  };
}

export function createLiveJourneySnapshot(itinerary: TransitItinerary, progress: JourneyShareProgress): LiveJourneySnapshot {
  const { stage, stepIndex, rideStopIndex, title, detail, nextLine } = progress;
  const current = itinerary.steps[stepIndex];
  const riding = stage === 'ride' && current?.kind === 'ride' ? current : undefined;
  const sharePosition = progress.position;
  const destination = progress.destination ?? itinerary.keyPoints.find(({ role }) => role === 'destination');
  const walkPosition: Coordinate | undefined = stage === 'walk' && sharePosition && sharePosition.accuracy <= 40
    ? [sharePosition.latitude, sharePosition.longitude] : undefined;
  return {
    stage,
    title: title.slice(0, 180), detail: detail?.slice(0, 240),
    currentLine: riding?.lineCode.slice(0, 32), nextLine: nextLine?.slice(0, 32),
    remainingStops: riding ? Math.max(0, riding.stopCount - rideStopIndex) : undefined,
    position: sharePosition ? {
      ...sharePosition, latitude: Number(sharePosition.latitude.toFixed(5)),
      longitude: Number(sharePosition.longitude.toFixed(5)), accuracy: Math.round(sharePosition.accuracy),
    } : null,
    steps: stage === 'replanning' ? [] : itinerary.steps.slice(stepIndex, stepIndex + 32).map((step, index) =>
      shareLeg(step, index === 0 ? walkPosition : undefined, index === 0 && riding ? rideStopIndex : 0)),
    destination: destination ? sharePoint(destination) : undefined,
  };
}
