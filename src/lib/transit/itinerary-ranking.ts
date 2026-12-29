import type { RoutePreference, TransitItinerary } from './contracts.ts';

type Metrics = Pick<TransitItinerary, 'walkingMinutes' | 'transferCount' | 'durationMinutes'>;

// Apply the same tie-break to the displayed alternatives, including fallback providers.
export function compareItineraries(a: Metrics, b: Metrics, preference: RoutePreference): number {
  const walking = a.walkingMinutes - b.walkingMinutes;
  const transfers = a.transferCount - b.transferCount;
  const duration = a.durationMinutes - b.durationMinutes;
  switch (preference) {
    case 'less-walking': return walking || transfers || duration;
    case 'fewer-transfers': return transfers || duration;
    case 'fastest': return duration || transfers;
  }
}
