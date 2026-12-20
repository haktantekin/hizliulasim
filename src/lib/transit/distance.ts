import type { Coordinate } from './contracts.ts';

const earthRadiusMeters = 6_371_000;
export const transitWalkingMetersPerSecond = 1.1;

const meters = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const kilometers = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

export function formatTransitDistance(distanceMeters: number): string {
  return distanceMeters < 1_000 ? `${meters.format(distanceMeters)} m` : `${kilometers.format(distanceMeters / 1_000)} km`;
}

export function haversineDistanceMeters(from: Coordinate, to: Coordinate): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (to[0] - from[0]) * radians;
  const longitudeDelta = (to[1] - from[1]) * radians;
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(from[0] * radians) * Math.cos(to[0] * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * earthRadiusMeters * Math.asin(Math.sqrt(Math.min(1, a)));
}
