import type { ISPARKPark } from '../../types/ispark.ts';
import type { TransitMapPoint } from './points.ts';
import { coordinatesInRouteSearchArea } from './route-search-area.ts';

export function parkingPoints(parks: ISPARKPark[]): TransitMapPoint[] {
  const points = parks.flatMap((park) => {
    const latitude = Number(park.lat.trim().replace(',', '.'));
    const longitude = Number(park.lng.trim().replace(',', '.'));
    if (!coordinatesInRouteSearchArea(latitude, longitude)) return [];

    const status = park.isOpen === 1 ? 'Açık' : 'Kapalı';
    const availability = park.isOpen === 1 && park.capacity > 0
      && park.emptyCapacity >= 0 && park.emptyCapacity <= park.capacity
      ? ` · ${park.emptyCapacity}/${park.capacity} boş yer` : '';
    const address = [park.district.trim(), park.workHours.trim(), `Son kayıt: ${status}${availability}`]
      .filter(Boolean).join(' · ');
    return [{ id: String(park.parkID), name: park.parkName.trim(), latitude, longitude, address }];
  });
  if (!points.length) throw new Error('İSPARK harita noktaları alınamadı.');
  return points;
}
