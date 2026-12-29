import { getIsparkSnapshot } from '../../../../services/ispark';
import { parkingPoints } from '../../../../lib/transit/parking-points.ts';
import { getToilets } from '../../../../lib/toilets/source.ts';
import { coordinatesInRouteSearchArea } from '../../../../lib/transit/route-search-area.ts';
import { getCityRestaurants } from '../../../../services/city-restaurants.ts';
import { cityRestaurantPoint } from '../../../../lib/city-restaurant-location.ts';
import { loadGuidePoints } from '../../../../services/guide-points-cache';
import { createTransitPointsHandler } from './handler.ts';

export const runtime = 'nodejs';

export const GET = createTransitPointsHandler({
  guides: loadGuidePoints,
  parking: async () => parkingPoints((await getIsparkSnapshot()).parks),
  toilets: async () => {
    const { toilets } = await getToilets();
    if (toilets.length === 0) throw new Error('Toilet database unavailable');

    return toilets
      .filter(({ lat, lng }) => coordinatesInRouteSearchArea(lat, lng))
      .map(({ id, name, lat, lng }) => ({ id, name, latitude: lat, longitude: lng }));
  },
  restaurants: async () => {
    const collection = await getCityRestaurants();
    const points = collection?.restaurants.flatMap(({ id, name, address, mapUrl }) => {
      const point = cityRestaurantPoint(mapUrl);
      return point ? [{ id, name, address, ...point }] : [];
    });
    if (!points?.length) throw new Error('City restaurant map points unavailable');
    return points;
  },
});
