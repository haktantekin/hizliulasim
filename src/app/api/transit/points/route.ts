import { getToilets } from '../../../../lib/toilets/source.ts';
import { coordinatesInRouteSearchArea } from '../../../../lib/transit/route-search-area.ts';
import { fetchTransitGuidePoints } from '../../../../services/wordpress.ts';
import { createTransitPointsHandler } from './handler.ts';

export const runtime = 'nodejs';

export const GET = createTransitPointsHandler({
  guides: () => fetchTransitGuidePoints(),
  toilets: async () => {
    const { toilets } = await getToilets();
    if (toilets.length === 0) throw new Error('Toilet database unavailable');

    return toilets
      .filter(({ lat, lng }) => coordinatesInRouteSearchArea(lat, lng))
      .map(({ id, name, lat, lng }) => ({ id, name, latitude: lat, longitude: lng }));
  },
});
