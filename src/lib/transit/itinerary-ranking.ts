import type { RoutePreference, TransitItinerary } from './contracts.ts';

type Metrics = Pick<TransitItinerary, 'walkingMinutes' | 'transferCount' | 'durationMinutes'> & Partial<Pick<TransitItinerary, 'steps'>>;

function steep(m: Metrics) {
  return m.steps?.reduce((n, leg) => n + (leg.kind === 'walk' ? leg.mobility?.steepMeters ?? 0 : 0), 0) ?? 0;
}

// Apply the same tie-break to the displayed alternatives, including fallback providers.
export function compareItineraries(a: Metrics, b: Metrics, preference: RoutePreference): number {
  const walking = a.walkingMinutes - b.walkingMinutes;
  const transfers = a.transferCount - b.transferCount;
  const duration = a.durationMinutes - b.durationMinutes;
  switch (preference) {
    case 'wheelchair':
    case 'stroller': return steep(a) - steep(b) || walking || transfers || duration;
    case 'less-walking': return walking || transfers || duration;
    case 'fewer-transfers': return transfers || duration;
    case 'fastest': return duration || transfers;
  }
}
