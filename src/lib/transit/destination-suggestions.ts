import { marmarayStations } from '../../data/transit/marmaray-stations.ts';
import type { Coordinate } from './contracts.ts';
import { haversineDistanceMeters } from './distance.ts';
import type { PlannerPrediction } from './presentation.ts';
import { coordinatesInRouteSearchArea } from './route-search-area.ts';
import type { PlannerLocation } from './share-url.ts';

// A broad line search needs all stations. A specific station or address
// still uses the usual place search instead of discarding the qualifier.
export function stationSuggestions(query: string): PlannerPrediction[] | undefined {
  const term = query.trim().toLocaleLowerCase('tr-TR').replaceAll('ı', 'i').replace(/\s+/gu, ' ');
  if (!/^marmaray(?: (?:istasyonu|istasyonlari|duragi|duraklari))?$/u.test(term.replaceAll('ğ', 'g'))) return;
  return marmarayStations.map(([name, latitude, longitude]) => ({
    id: `marmaray:${name}`, description: `${name} Marmaray İstasyonu`, coordinate: [latitude, longitude],
  }));
}

export type DistanceSuggestion = PlannerPrediction & { distanceMeters?: number };

export function sortByProximity(
  predictions: PlannerPrediction[], origin: PlannerLocation, coordinates: ReadonlyMap<string, Coordinate>,
): DistanceSuggestion[] {
  if (!coordinatesInRouteSearchArea(origin.latitude, origin.longitude)) return predictions;
  return predictions.map((prediction): DistanceSuggestion => {
    const coordinate = prediction.coordinate ?? coordinates.get(prediction.id);
    if (!coordinate || !coordinatesInRouteSearchArea(...coordinate)) return prediction;
    return {
      ...prediction,
      distanceMeters: haversineDistanceMeters([origin.latitude, origin.longitude], coordinate),
    };
  }).sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity));
}

export function prioritizeExactPlace(query: string, predictions: PlannerPrediction[]) {
  const normalize = (text: string) => text.trim().toLocaleLowerCase('tr-TR').replaceAll('ı', 'i');
  const term = normalize(query);
  const score = ({ description }: PlannerPrediction) => {
    const [name, city] = description.split(/[,/]/u).map(normalize);
    return name === term ? (city === 'istanbul' ? 2 : 1) : 0;
  };
  return [...predictions].sort((a, b) => score(b) - score(a));
}
