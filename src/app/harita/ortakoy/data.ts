import line from './line.json';
import walks from './walks.json';
import type { Direction, Point, Walk } from './engine-types';
import { buildTransitPlannerDestinationUrl, buildTransitPlannerUrl } from '@/lib/transit/share-url';

export type Stop = { code: string; name: string; point: Point };
export const routes = line as Record<Direction, { path: Point[]; stops: Stop[]; direction: string }>;
export const paths = walks as Record<Walk, { path: Point[]; meters: number }>;
export const mosque = { name: 'Ortaköy Büyük Mecidiye Camii', point: [29.02694, 41.04722] as Point };
export const guide = '/ulasim-rehberi/camiler/buyuk-mecidiye-camii';
export const title = { G: 'İstinye Dereiçi', D: 'Kabataş' };
export const walkId = (d: Direction): Walk => (d === 'G' ? '112071' : '112072');
export const shortName = (name: string) => name.replace('Ortaköy - ', '');
export function location(p: Pick<Stop, 'point' | 'name'>) {
  return { name: p.name, latitude: p.point[1], longitude: p.point[0] };
}
export const directions = (place: Pick<Stop, 'point' | 'name'>) =>
  buildTransitPlannerDestinationUrl(location(place), { locateOrigin: true });
export const fromStop = (s: Stop) =>
  buildTransitPlannerUrl({
    origin: location({ ...s, name: s.name + ' Durağı (' + s.code + ')' }),
    destination: location(mosque),
    preference: 'fastest',
    travelMode: 'walking',
    departureAt: new Date().toISOString(),
  });
export { clock } from './clock';
