import { unstable_cache } from 'next/cache';
import { fetchTransitGuidePoints } from './wordpress';

export const loadGuidePoints = unstable_cache(
  () => fetchTransitGuidePoints(), ['public-guide-map-v2'], { revalidate: 300 },
);
