import type { Coordinate } from '../transit/contracts.ts';
import { coordinatesInRouteSearchArea } from '../transit/route-search-area.ts';
import { buildTransitPlannerDestinationUrl, type PlannerLocation } from '../transit/share-url.ts';
import type { RoadMode } from './road.ts';

export function roadUrl(latitude: number, longitude: number, name: string, mode: RoadMode = 'walking') {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return '/yol-tarifi';
  const params = new URLSearchParams({ rota: [latitude.toFixed(5), longitude.toFixed(5)].join(','), ad: name.slice(0,120), tur: mode });
  return '/yol-tarifi?' + params;
}

export function placeRoute(place: PlannerLocation) {
  return coordinatesInRouteSearchArea(place.latitude, place.longitude)
    ? buildTransitPlannerDestinationUrl(place, { locateOrigin: true })
    : roadUrl(place.latitude, place.longitude, place.name);
}

export function readRoadTarget(params: URLSearchParams) {
  const pair = params.get('rota')?.split(',').map(Number);
  if (!pair || pair.length !== 2 || !pair.every(Number.isFinite) ||
    pair[0] < 35 || pair[0] > 43 || pair[1] < 25 || pair[1] > 46) return;
  const mode: RoadMode = params.get('tur') === 'driving' ? 'driving' : 'walking';
  return { destination: pair as Coordinate, name: params.get('ad')?.trim().slice(0,120) || 'Hedef', mode };
}
