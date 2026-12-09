import type { TransitBoardingPoint, TransitItinerary } from './contracts.ts';

/** Keep origin, destination and walk-only transfer endpoints from the itinerary's named points. */
export function collectKeyPoints(itinerary: Pick<TransitItinerary, 'steps' | 'keyPoints'>): TransitBoardingPoint[] {
  const points: TransitBoardingPoint[] = [];
  const origin = itinerary.keyPoints.find(({ role }) => role === 'origin');
  const destination = itinerary.keyPoints.find(({ role }) => role === 'destination');
  const transfers = itinerary.keyPoints.filter(({ role }) => role === 'transfer');
  if (origin) points.push(origin);
  for (const [index, step] of itinerary.steps.entries()) {
    const previous = itinerary.steps[index - 1];
    const next = itinerary.steps[index + 1];
    if (step.kind === 'ride') {
      if (previous?.kind !== 'ride' || previous.alight.stopId === undefined || previous.alight.stopId !== step.board.stopId) {
        points.push(step.board);
      }
      const changeHere = next?.kind === 'ride' && step.alight.stopId !== undefined && step.alight.stopId === next.board.stopId;
      points.push(changeHere ? { ...step.alight, role: 'transfer' } : step.alight);
    } else if (index > 0 && next?.kind === 'walk') {
      const end = step.geometry.at(-1);
      const transferIndex = end ? transfers.findIndex(({ coordinate }) => coordinate[0] === end[0] && coordinate[1] === end[1]) : -1;
      if (transferIndex >= 0) points.push(...transfers.splice(transferIndex, 1));
    }
  }
  if (destination) points.push(destination);
  return points;
}
