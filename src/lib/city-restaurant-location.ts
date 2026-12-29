import type { CityRestaurant } from './city-restaurants.ts';
import type { Coordinate } from './transit/contracts.ts';
import { haversineDistanceMeters } from './transit/distance.ts';
import { coordinatesInRouteSearchArea } from './transit/route-search-area.ts';

// İBB's embed uses "duk" for the pin. Its map centre can be somewhere else.
export function cityRestaurantPoint(mapUrl: string | null) {
  if (!mapUrl) return null;
  try {
    const url = new URL(mapUrl);
    if (url.origin !== 'https://harita.istanbul' || url.username || url.password) return null;
    const pin = url.searchParams.getAll('duk');
    if (pin.length !== 1 || !/^\d+(?:\.\d+)?,\d+(?:\.\d+)?$/.test(pin[0])) return null;
    const [latitude, longitude] = pin[0].split(',').map(Number);
    return coordinatesInRouteSearchArea(latitude, longitude) ? { latitude, longitude } : null;
  } catch {
    return null;
  }
}

export function rankCityRestaurants(restaurants: readonly CityRestaurant[], origin: Coordinate | null) {
  const rows = restaurants.map(restaurant => {
    const point = cityRestaurantPoint(restaurant.mapUrl);
    const distance = point && origin ? haversineDistanceMeters(origin, [point.latitude, point.longitude]) : null;
    return { restaurant, point, distance };
  });
  if (origin) rows.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
  return rows;
}
