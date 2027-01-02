import type { Coordinate, TransitItinerary, TransitRouteRequest } from './contracts.ts';
import type { Mobility } from './mobility.ts';
import type { MobilityPath, WalkingRouter } from './mobility-network.ts';
import type { NearbyStop } from './spatial.ts';
import type { JourneySegment, StopWalk } from './router.ts';
import { buildWalkingItinerary } from './walking-route.ts';
import { haversineDistanceMeters } from './distance.ts';

export function mobilityPlanner(
  query: TransitRouteRequest,
  profile: Mobility,
  paths: WalkingRouter,
) {
  const access = new Map<string, MobilityPath | null>();
  const egress = new Map<string, MobilityPath | null>();

  function walking(now: Date) {
    let results = paths(query.origin, query.destination, profile, true);
    // Do not use unverified connections to catch a bus or time a transfer.
    if (!results.length && query.travelMode === 'walking')
      results = paths(query.origin, query.destination, profile, true, true);
    return results.flatMap((path) => {
      if (
        query.arrivalAt &&
        query.arrivalAt.getTime() - path.seconds * 1000 < Math.max(now.getTime(), query.departureAt.getTime())
      )
        return [];
      const itinerary = buildWalkingItinerary(
        query,
        now,
        path.coordinates,
        path.seconds,
        path.meters,
        'hu-pedestrian-v3',
      );
      const leg = itinerary.steps[0];
      if (leg.kind === 'walk') leg.mobility = path.mobility;
      if (!path.mobility.turns.length) {
        itinerary.metadata.approximateWalking = true;
        itinerary.metadata.notices = [path.mobility.steepMeters > 0
          ? 'Dik eğim nedeniyle bu rota yalnızca önizlenebilir.'
          : 'Yaya bağlantısı doğrulanamadı. Bu önizleme yönlendirme için kullanılamaz.'];
      }
      return [itinerary];
    });
  }
  function stops(nearby: NearbyStop[], role: 'access' | 'egress'): StopWalk[] {
    const cache = role === 'access' ? access : egress;
    return nearby.flatMap(({ stop, distanceMeters }) => {
      const id = stop.stopId;
      if (distanceMeters < 1) return [{ stopId: id, distanceMeters: 0, walkingSeconds: 0 }];
      if (!cache.has(id)) {
        const p: Coordinate = [stop.latitude, stop.longitude];
        const result = role === 'access' ? paths(query.origin, p, profile) : paths(p, query.destination, profile);
        cache.set(id, result.find(p => !p.mobility.endsBeforeGate && !p.mobility.sidewalkGaps) ?? null);
      }
      const path = cache.get(id);
      return path ? [{ stopId: id, distanceMeters: path.meters, walkingSeconds: path.seconds }] : [];
    });
  }
  // Stop access and egress were already timed before searching departures.
  // Drop any transfer whose detour no longer fits its connection window.
  function apply(segments: JourneySegment[], itinerary: TransitItinerary) {
    let walked = 0;
    for (const [index, segment] of segments.entries()) {
      if (segment.kind !== 'walk') continue;
      const leg = itinerary.steps[index];
      if (leg?.kind !== 'walk') return false;
      if (!segment.walkingSeconds && !segment.distanceMeters) {
        if (!leg.geometry.length || haversineDistanceMeters(leg.geometry[0], leg.geometry.at(-1)!) >= 1) return false;
        leg.geometryQuality = 'exact';
        leg.mobility = { profile, steepMeters: 0, approachMeters: 0, turns: [] };
        continue;
      }
      const path =
        segment.role === 'access'
          ? access.get(segment.toStopId)
          : segment.role === 'egress'
            ? egress.get(segment.fromStopId)
            : paths(leg.geometry[0], leg.geometry.at(-1)!, profile)[0];
      if (
        !path || path.mobility.profile !== profile || path.mobility.sidewalkGaps || path.mobility.endsBeforeGate ||
        haversineDistanceMeters(leg.geometry[0], path.coordinates[0]) > 31 ||
        haversineDistanceMeters(leg.geometry.at(-1)!, path.coordinates.at(-1)!) > 31
      )
        return false;
      if (segment.role === 'transfer' && path.seconds > segment.walkingSeconds) return false;
      segment.walkingSeconds = path.seconds;
      walked += path.seconds;
      leg.geometry = path.coordinates;
      leg.geometryQuality = 'exact';
      leg.distanceMeters = path.meters;
      leg.mobility = path.mobility;
    }
    itinerary.walkingMinutes = Math.ceil(walked / 60);
    itinerary.metadata.approximateWalking = false;
    itinerary.metadata.geometryQuality = itinerary.steps.some((s) => s.geometryQuality === 'approximate')
      ? 'approximate'
      : 'exact';
    return true;
  }
  return { walking, stops, apply };
}
