import { getIsparkSnapshot } from '../../../../services/ispark';
import { parkingPoints } from '../../../../lib/transit/parking-points.ts';
import { getToilets } from '../../../../lib/toilets/source.ts';
import { coordinatesInRouteSearchArea } from '../../../../lib/transit/route-search-area.ts';
import { getCityRestaurants } from '../../../../services/city-restaurants.ts';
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
      if (!mapUrl) return [];
      // İBB's harita.istanbul embed places the pin at the `duk` latitude and longitude.
      const coordinates = new URL(mapUrl).searchParams.get('duk')?.split(',');
      if (coordinates?.length !== 2) return [];

      const [latitude, longitude] = coordinates.map(Number);
      return coordinatesInRouteSearchArea(latitude, longitude) ? [{ id, name, address, latitude, longitude }] : [];
    });
    if (!points?.length) throw new Error('City restaurant map points unavailable');
    return points;
  },
});
