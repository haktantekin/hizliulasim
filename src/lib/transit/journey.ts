import type { Coordinate, TransitItinerary, TransitLeg, TransitStopReference } from './contracts.ts';
import { mobilityLevel } from './mobility.ts';

type Ride = Extract<TransitLeg, { kind: 'ride' }>;

export type JourneyBoardingDetails = Pick<Ride, 'lineCode' | 'board' | 'alight' | 'stopCount' | 'headsign'>;

type JourneyStage = { stepIndex: number } & (
  | {
    kind: 'walk'; target?: Coordinate; targetName?: string; durationMinutes: number;
    final: boolean; transfer: boolean; nextRide?: Ride;
  }
  | { kind: 'board'; ride: Ride; transfer: boolean }
  | { kind: 'ride'; ride: Ride }
);

export interface JourneyProgress {
  readonly stageIndex: number;
  readonly rideStopIndex: number;
}

interface JourneyPosition {
  latitude: number;
  longitude: number;
  accuracy: number;
}

interface JourneyStageDescription {
  stepIndex: number | null;
  stepNumber: number;
  stepCount: number;
  complete: boolean;
  canGoBack: boolean;
  advanceDisabled?: boolean;
  title: string;
  detail?: string;
  boarding?: JourneyBoardingDetails;
  advanceLabel: string;
}

export const initialJourneyProgress: JourneyProgress = { stageIndex: 0, rideStopIndex: 0 };

const maxAccuracyMeters = 40;
const walkingArrivalMeters = 45;
const stopMatchMeters = 55;
const radians = Math.PI / 180;
const metersPerDegree = 6_371_000 * radians;

export function buildTransitJourney(itinerary: TransitItinerary): JourneyStage[] {
  const level = mobilityLevel(itinerary);
  if (level && level !== 'verified') return [];
  const stages: JourneyStage[] = [];
  let hasRidden = false;
  for (const [stepIndex, step] of itinerary.steps.entries()) {
    if (step.kind === 'ride') {
      stages.push({ kind: 'board', stepIndex, ride: step, transfer: hasRidden }, { kind: 'ride', stepIndex, ride: step });
      hasRidden = true;
      continue;
    }

    const nextStep = itinerary.steps[stepIndex + 1];
    const nextRide = nextStep?.kind === 'ride' ? nextStep : undefined;
    const target = step.geometry.at(-1);
    const namedEnd = target && itinerary.keyPoints.find(({ coordinate, role }) =>
      role !== 'origin' && coordinate[0] === target[0] && coordinate[1] === target[1]);
    stages.push({
      kind: 'walk', stepIndex, target, durationMinutes: step.durationMinutes,
      targetName: namedEnd?.name,
      final: !nextStep, transfer: hasRidden && !!nextStep, nextRide,
    });
  }
  return stages;
}

export function advanceJourney(stages: readonly JourneyStage[], progress: JourneyProgress, direction: 'next' | 'back'): JourneyProgress {
  const next = Math.min(stages.length, Math.max(0, progress.stageIndex + (direction === 'next' ? 1 : -1)));
  return next === progress.stageIndex ? progress : { stageIndex: next, rideStopIndex: 0 };
}

export function isJourneyPositionReliable({ latitude, longitude, accuracy }: JourneyPosition): boolean {
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && Number.isFinite(longitude) && Math.abs(longitude) <= 180
    && Number.isFinite(accuracy) && accuracy > 0 && accuracy <= maxAccuracyMeters;
}

function distanceTo({ latitude, longitude }: JourneyPosition, coordinate: Coordinate): number {
  // This local projection measures distances around a stop within the same city.
  const longitudeMeters = metersPerDegree * Math.cos(latitude * radians);
  return Math.hypot((coordinate[0] - latitude) * metersPerDegree, (coordinate[1] - longitude) * longitudeMeters);
}

export function trackJourneyPosition(stages: readonly JourneyStage[], progress: JourneyProgress, position: JourneyPosition,
  trackingStops?: readonly TransitStopReference[]): JourneyProgress {
  const stage = stages[progress.stageIndex];
  if (!stage || stage.kind === 'board' || !isJourneyPositionReliable(position)) return progress;
  if (stage.kind === 'walk') {
    return stage.target && distanceTo(position, stage.target) + position.accuracy <= walkingArrivalMeters
      ? advanceJourney(stages, progress, 'next')
      : progress;
  }

  const stops = trackingStops ?? stage.ride.stops;
  if (!stops || stops.length < 2) return progress;

  let closestIndex = 0;
  let closestDistance = Infinity;
  let nextClosestDistance = Infinity;
  for (const [index, stop] of stops.entries()) {
    const distance = distanceTo(position, stop.coordinate);
    if (distance < closestDistance) {
      nextClosestDistance = closestDistance;
      closestIndex = index;
      closestDistance = distance;
    } else {
      nextClosestDistance = Math.min(nextClosestDistance, distance);
    }
  }

  // Preserve order and ignore ambiguous fixes, including a stop visited twice on a loop.
  if (closestIndex <= progress.rideStopIndex || closestDistance > stopMatchMeters
    || nextClosestDistance - closestDistance <= Math.max(10, position.accuracy * 2)) return progress;
  return { ...progress, rideStopIndex: closestIndex };
}

export function describeJourneyStage(stages: readonly JourneyStage[], progress: JourneyProgress): JourneyStageDescription {
  const stage = stages[progress.stageIndex];
  const counter = {
    stepIndex: stage?.stepIndex ?? null,
    stepNumber: Math.min(progress.stageIndex + 1, stages.length),
    stepCount: stages.length,
    complete: !stage,
    canGoBack: progress.stageIndex > 0,
  };
  if (!stage) return { ...counter, title: 'Yolculuk tamamlandı', advanceLabel: 'Kapat' };
  if (stage.kind === 'walk') {
    const title = stage.final ? 'Hedefe yürü' : stage.transfer ? 'Aktarma durağına yürü' : 'Biniş durağına yürü';
    const detail = [stage.nextRide?.lineCode ?? stage.targetName, stage.durationMinutes > 0 && `${stage.durationMinutes} dk yürüyüş`]
      .filter(Boolean).join(' · ');
    return { ...counter, title, detail, boarding: stage.nextRide,
      advanceLabel: stage.final ? 'Hedefe vardım' : 'Yürüyüşü tamamladım' };
  }

  const { ride } = stage;
  if (stage.kind === 'board') {
    return {
      ...counter, title: `${ride.lineCode} hattına ${stage.transfer ? 'aktarma yap' : 'bin'}`,
      boarding: ride, advanceLabel: 'Elle ilerle',
    };
  }

  const remaining = ride.stops ? Math.max(0, ride.stops.length - 1 - progress.rideStopIndex) : undefined;
  let title = 'İniş durağında in';
  const passedAlighting = progress.rideStopIndex > ride.stopCount;
  if (passedAlighting) title = 'Planlanan iniş durağını geçtin';
  else if (remaining === 0) title = 'İniş durağına yaklaştın';
  else if (remaining === 1) title = 'Sonraki durakta in';
  else if (remaining !== undefined) title = `${remaining} durak sonra in`;
  return { ...counter, title, detail: ride.lineCode, boarding: ride, advanceLabel: 'İndim', advanceDisabled: passedAlighting };
}
