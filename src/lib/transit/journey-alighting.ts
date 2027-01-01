import type { TransitAlightingOption, TransitBoardingPoint, TransitItinerary, TransitLeg } from './contracts.ts';
import { haversineDistanceMeters, transitWalkingMetersPerSecond } from './distance.ts';
import { collectKeyPoints } from './itinerary-points.ts';

type Ride = Extract<TransitLeg, { kind: 'ride' }>;
export type AlightingDirection = 'previous' | 'next';

export interface JourneyAlightingChange {
  stepIndex: number;
  original: TransitItinerary;
  direction: AlightingDirection;
  needsReroute: boolean;
}

type AlightingChoice = { name: string; target: AlightingDirection | 'original' };
export type JourneyAlightingChoices = Partial<Record<AlightingDirection, AlightingChoice>>;

const istanbulClock = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function getJourneyAlightingChoices(ride: Ride, rideStopIndex: number, changed?: AlightingDirection): JourneyAlightingChoices {
  if (!ride.stops) return {};
  if (changed === 'previous') return rideStopIndex <= ride.stopCount
    ? { next: { name: ride.alight.name, target: 'original' } } : {};
  if (changed === 'next') return rideStopIndex <= ride.stopCount
    ? { previous: { name: ride.alight.name, target: 'original' } } : {};

  const { previous, next } = ride.alightingOptions ?? {};
  return {
    ...(previous && ride.stopCount > 1 && rideStopIndex < ride.stopCount && {
      previous: { name: previous.point.name, target: 'previous' },
    }),
    ...(next && rideStopIndex <= ride.stopCount + 1 && { next: { name: next.point.name, target: 'next' } }),
  };
}

function changeRide(ride: Ride, choice: TransitAlightingOption, direction: AlightingDirection): Ride | null {
  if (!ride.stops || (direction === 'previous' && ride.stopCount <= 1)) return null;
  const { stopId, name, coordinate } = choice.point;
  const arrival = Date.parse(choice.arrivalAt);
  if (!stopId || !Number.isFinite(arrival)) return null;
  const original = ride.stops.at(-2);
  if (direction === 'previous' && original?.stopId !== stopId) return null;

  const stops = direction === 'previous' ? ride.stops.slice(0, -1) : [...ride.stops, { stopId, name, coordinate }];
  const geometry = stops.map((stop) => stop.coordinate);
  const distanceMeters = Math.round(geometry.slice(1).reduce((sum, point, index) =>
    sum + haversineDistanceMeters(geometry[index], point), 0));
  return { ...ride, alight: choice.point, stops, stopCount: stops.length - 1, geometry, distanceMeters,
    geometryQuality: 'approximate', arrivalTime: istanbulClock.format(arrival), durationMinutes: choice.durationMinutes };
}

function attachJourneySteps(original: TransitItinerary, steps: TransitLeg[], keyPoints: TransitBoardingPoint[]): TransitItinerary {
  const durationMinutes = steps.reduce((sum, step) => sum + step.durationMinutes
    + (step.kind === 'ride' ? step.iettTiming?.waitMinutes ?? 0 : 0), 0);
  const walkingMinutes = steps.reduce((sum, step) => sum + (step.kind === 'walk' ? step.durationMinutes : 0), 0);
  const transferCount = Math.max(0, steps.filter(({ kind }) => kind === 'ride').length - 1);
  return {
    steps, durationMinutes, walkingMinutes, transferCount, departureTime: original.departureTime,
    arrivalTime: steps.at(-1)?.arrivalTime ?? original.arrivalTime,
    keyPoints: collectKeyPoints({ steps, keyPoints }),
    metadata: { ...original.metadata, geometryQuality: 'approximate', approximateWalking: true },
  };
}

export function replaceJourneyAlighting(original: TransitItinerary, stepIndex: number, direction: AlightingDirection):
  { itinerary: TransitItinerary; change: JourneyAlightingChange } | null {
  const ride = original.steps[stepIndex];
  if (ride?.kind !== 'ride') return null;
  const choice = ride.alightingOptions?.[direction];
  if (!choice) return null;
  const updated = changeRide(ride, choice, direction);
  if (!updated) return null;

  const steps = [...original.steps.slice(0, stepIndex), updated];
  const needsReroute = original.steps.slice(stepIndex + 1).some(({ kind }) => kind === 'ride');
  const destination = original.keyPoints.find(({ role }) => role === 'destination');
  if (!needsReroute && destination) {
    const from = updated.alight.coordinate;
    const to = destination.coordinate;
    const distanceMeters = haversineDistanceMeters(from, to);
    const walkingSeconds = Math.ceil(distanceMeters / transitWalkingMetersPerSecond);
    if (walkingSeconds > 0) {
      steps.push({ kind: 'walk', mode: 'walking', geometry: [from, to], geometryQuality: 'approximate',
        durationMinutes: Math.ceil(walkingSeconds / 60), distanceMeters: Math.round(distanceMeters),
        departureTime: updated.arrivalTime, arrivalTime: istanbulClock.format(Date.parse(choice.arrivalAt) + walkingSeconds * 1000) });
    }
  }
  const keyPoints = needsReroute ? original.keyPoints.filter(({ role }) => role !== 'destination') : original.keyPoints;
  return { itinerary: attachJourneySteps(original, steps, keyPoints), change: { stepIndex, original, direction, needsReroute } };
}

export function joinRemainingJourney(adjusted: TransitItinerary, stepIndex: number, remaining: TransitItinerary): TransitItinerary {
  const points = [
    ...adjusted.keyPoints.filter(({ role }) => role !== 'destination'),
    ...remaining.keyPoints.filter(({ role }) => role !== 'origin'),
  ];
  return attachJourneySteps(adjusted, [...adjusted.steps.slice(0, stepIndex + 1), ...remaining.steps], points);
}
