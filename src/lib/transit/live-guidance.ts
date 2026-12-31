import type { RoadPath } from '../maps/road.ts';
import type { Coordinate } from './contracts.ts';
import { haversineDistanceMeters as distance } from './distance.ts';
import type { buildTransitJourney, JourneyProgress } from './journey.ts';
import type { FollowTarget } from './journey-follow.ts';
import type { LiveJourneyPosition } from './live-journey.ts';

type Stage = ReturnType<typeof buildTransitJourney>[number];
type Walk = {
  path?: RoadPath | null;
  tracking: boolean;
  liveIndex: number;
  liveMeters?: number;
};

export type LiveCue = {
  kind: 'walk' | 'board' | 'ride' | 'prepare' | 'exit' | 'check';
  title: string;
  hint: string;
  meters?: number;
  alongPath?: boolean;
  mapTarget?: FollowTarget;
};

// The active instruction follows GPS even while the user previews another turn.
// Distances for walking maneuvers are along the path. Stop distances are estimates.
export function liveGuidance(
  stage: Stage | undefined,
  progress: JourneyProgress,
  fix: LiveJourneyPosition | null,
  target?: FollowTarget,
  walk?: Walk | null,
  nextStage?: Stage,
): LiveCue | undefined {
  if (!stage || !fix) return;
  const here: Coordinate = [fix.latitude, fix.longitude];
  if (stage.kind === 'walk') {
    const destination = stage.nextRide?.board.name ?? stage.targetName ?? 'Hedef';
    const action = stage.nextRide ? destination + ' durağına yürü' : destination + ' yönünde yürü';
    const turn = walk?.path?.turns?.[walk.liveIndex];
    if (turn && walk?.tracking) {
      const next = walk.path?.turns?.[walk.liveIndex + 1];
      const coordinate = walk.path?.coordinates[turn.end];
      const upcoming = next && coordinate && target && distance(coordinate, target.coordinate) > 15
        ? { label: 'Sonraki adım' as const, name: next.instruction, coordinate,
            meters: Math.round(distance(here, coordinate)) } : undefined;
      return { kind: 'walk', title: turn.instruction, alongPath: true,
        hint: next ? 'Sonra · ' + next.instruction : action, meters: walk.liveMeters, mapTarget: upcoming };
    }
    if (turn) return { kind: 'check', title: 'Yürüyüş rotasından uzaktasın', hint: action };
    return { kind: 'walk', title: action, meters: target?.meters,
      hint: stage.nextRide ? 'Sonra · ' + stage.nextRide.lineCode + ' hattına bin' : 'Haritadaki hedefi takip et' };
  }

  const { ride } = stage;
  const line = ride.lineCode;
  if (stage.kind === 'board') {
    const direction = ride.headsign ? ride.headsign + ' yönü' : 'Araçtaki yönü kontrol et';
    if (target?.meters != null && target.meters > 60) {
      return { kind: 'check', title: ride.board.name + ' durağını kontrol et', meters: target.meters,
        hint: line + ' · ' + direction + ' · Bindiysen “Bindim”e dokun' };
    }
    return { kind: 'board', title: line + ' hattına ' + (stage.transfer ? 'aktarma yap' : 'bin'),
      hint: ride.board.name + ' · ' + direction };
  }

  const i = progress.rideStopIndex;
  const name = ride.alight.name;
  if (i > ride.stopCount) return { kind: 'check', title: 'İniş durağını geçtin', hint: line + ' · ' + name };
  const meters = Math.round(distance(here, ride.alight.coordinate));
  const remaining = ride.stops?.length ? ride.stopCount - i : undefined;
  if (i === ride.stopCount && meters + fix.accuracy <= 45) {
    const transfer = nextStage?.kind === 'board' ? nextStage.ride : undefined;
    const hint = transfer ? 'Sonra · ' + transfer.lineCode + ' hattına aktarma yap' +
      (transfer.headsign ? ' · ' + transfer.headsign + ' yönü' : '') : line + ' · İndiğinde “İndim”e dokun';
    return { kind: 'exit', title: name + ' durağında in', hint };
  }
  if (remaining === 1 || i === ride.stopCount || (remaining == null && meters <= 220)) {
    return { kind: 'prepare', title: name + ' durağında inmeye hazırlan',
      hint: line + (remaining === 1 ? ' · Sonraki durakta in' : ' · İniş durağı'), meters };
  }
  return { kind: 'ride', title: remaining == null ? name + ' durağına kadar devam et' :
    'Sıradaki durak · ' + (target?.name ?? name),
    hint: line + ' · ' + (remaining == null ? 'İniş durağı' : remaining + ' durak sonra ' + name + ' durağında in'),
    meters: target?.meters };
}
