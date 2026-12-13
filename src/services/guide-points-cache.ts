import { unstable_cache } from 'next/cache';
import backup from '../data/guide-points.snapshot.json';
import { createGuideSource, guideRefreshSeconds, parseGuideSnapshot } from './guide-snapshot';

const source = createGuideSource(parseGuideSnapshot(backup));
const cached = unstable_cache(() => source.refresh(), ['public-guide-file-v2'], { revalidate: guideRefreshSeconds });

export async function loadGuidePoints() {
  // Remember good hits from the shared cache even on a newly started worker.
  return source.remember(await cached().catch(() => source.refresh())).points;
}
