import type { TransitItinerary, TransitLeg } from './contracts.ts';
import type { WalkWarning } from './walk-access.ts';

export type Mobility = 'stroller' | 'wheelchair';
export type SidewalkGap = { start: number; end: number; street: string; meters: number };
export const sidewalkGapColor = '#b46905';
export const obstacleColor = '#c02542';
export const mobilityLevels = {
  verified: 'Doğrulanmış rota',
  partial: 'Kısmen doğrulanmış rota',
  obstacle: 'Engel bulunan rota',
} as const;
export type MobilityLevel = keyof typeof mobilityLevels;
type Assessment = NonNullable<Extract<TransitLeg, { kind: 'walk' }>['mobility']>;

// A known obstacle takes precedence over missing pavement evidence. Ending
// before a gate never verifies passage through it. No route has no level.
export function walkLevel(info: Assessment): MobilityLevel {
  if (info.steepMeters > 0) return 'obstacle';
  if (info.sidewalkGaps?.length || !info.verified || info.approachMeters > 2 || !info.turns.length) return 'partial';
  return 'verified';
}

export function mobilityLevel(itinerary?: TransitItinerary | null, warnings: WalkWarning[] = []): MobilityLevel | undefined {
  if (itinerary?.metadata.unverifiedAccess) {
    const barriers = itinerary.metadata.previewBarriers;
    if (barriers && (barriers.steps || barriers.kerbs || barriers.slopes)) return 'obstacle';
    return warnings.some(w => w.kind !== 'sidewalk') ? 'obstacle' : 'partial';
  }
  if (!itinerary?.steps.some(s => s.kind === 'walk' && s.mobility)) return;
  if (warnings.some(w => w.kind !== 'sidewalk')) return 'obstacle';
  let level: MobilityLevel = warnings.length ? 'partial' : 'verified';
  let hasWalk = false;
  for (const leg of itinerary.steps) {
    if (leg.kind !== 'walk') continue;
    if (leg.distanceMeters === 0 && !leg.mobility?.sidewalkGaps?.length && !leg.mobility?.steepMeters) continue;
    hasWalk = true;
    const current = leg.mobility ? walkLevel(leg.mobility) : 'partial';
    if (current === 'obstacle') return current;
    if (current === 'partial') level = current;
  }
  return hasWalk ? level : 'partial';
}

export function sidewalkGaps(itinerary?: TransitItinerary | null) {
  return itinerary?.steps.flatMap(leg => leg.kind === 'walk' ? leg.mobility?.sidewalkGaps ?? [] : []) ?? [];
}

export function isMobility(value: unknown): value is Mobility {
  return value === 'stroller' || value === 'wheelchair';
}

export const mobilityLabels = {
  stroller: 'Bebek arabası',
  wheelchair: 'Tekerlekli sandalye',
} as const;

// Same envelope as the Istanbul 3D basemap. The graph itself is clipped to TR-34.
export const mobilityArea: [number, number, number, number] = [40.73, 27.87, 41.64, 30.04];
