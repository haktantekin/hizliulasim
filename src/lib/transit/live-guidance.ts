import type { RoadPath } from '../maps/road.ts';
import type { Coordinate } from './contracts.ts';
import { haversineDistanceMeters as distance } from './distance.ts';
import type { buildTransitJourney, JourneyProgress } from './journey.ts';
import { usesStations, type FollowTarget } from './journey-follow.ts';
import type { LiveJourneyPosition } from './live-journey.ts';
import { suggestedExit } from './metro-exits.ts';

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
  exitNode?: number;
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
    const action = stage.nextRide ? destination + (usesStations(stage.nextRide.mode) ? ' istasyonuna yürü' : ' durağına yürü') : destination + ' yönünde yürü';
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
  const station = usesStations(ride.mode);
  const place = station ? 'istasyon' : 'durak';
  const atStop = station ? ' istasyonunda' : ' durağında';
  if (stage.kind === 'board') {
    const direction = ride.headsign ? ride.headsign + ' yönü' : 'Araçtaki yönü kontrol et';
    if (target?.meters != null && target.meters > 60) {
      return { kind: 'check', title: ride.board.name + (station ? ' istasyonunu' : ' durağını') + ' kontrol et', meters: target.meters,
        hint: line + ' · ' + direction + ' · Hareket yönün kontrol ediliyor' };
    }
    return { kind: 'board', title: line + ' hattına ' + (stage.transfer ? 'aktarma yap' : 'bin'),
      hint: ride.board.name + ' · ' + direction };
  }

  const i = progress.rideStopIndex;
  const name = ride.alight.name;
  if (i > ride.stopCount) return { kind: 'check', title: 'İniş durağını geçtin', hint: line + ' · ' + name };
  const meters = Math.round(distance(here, ride.alight.coordinate));
  const remaining = ride.stops?.length ? ride.stopCount - i : undefined;
  const exit = nextStage?.kind === 'walk' && nextStage.final ? suggestedExit(ride, nextStage.target) : undefined;
  if (i === ride.stopCount && meters + fix.accuracy <= 45) {
    if (exit) return { kind: 'exit', title: name + atStop + ' in', exitNode: exit.node,
      hint: 'Önerilen çıkış · ' + exit.label,
      mapTarget: { label: 'Önerilen çıkış', name: exit.label, coordinate: exit.coordinate,
        meters: Math.round(distance(here, exit.coordinate)) } };
    const transfer = nextStage?.kind === 'board' ? nextStage.ride : undefined;
    const hint = transfer ? 'Sonra · ' + transfer.lineCode + ' hattına aktarma yap' +
      (transfer.headsign ? ' · ' + transfer.headsign + ' yönü' : '') : line + (nextStage?.kind === 'walk'
        ? ' · Sonra ' + (nextStage.nextRide?.board.name ?? nextStage.targetName ?? 'hedef') + ' yönünde yürü'
        : ' · İniş noktasına geldin');
    return { kind: 'exit', title: name + atStop + ' in', hint };
  }
  if (remaining === 1 || i === ride.stopCount || (remaining == null && meters <= 220)) {
    return { kind: 'prepare', title: name + atStop + ' inmeye hazırlan', exitNode: exit?.node,
      hint: exit ? line + ' · Önerilen çıkış · ' + exit.label :
        line + (remaining === 1 ? (station ? ' · Sonraki istasyonda in' : ' · Sonraki durakta in') : ' · İniş noktası'), meters };
  }
  return { kind: 'ride', title: remaining == null ? name + ' yönünde devam et' :
    'Sıradaki ' + place + ' · ' + (target?.name ?? name),
    hint: line + ' · ' + (remaining == null ? 'İniş noktası' : remaining + ' ' + place + ' sonra ' + name + atStop + ' in'),
    meters: target?.meters };
}
