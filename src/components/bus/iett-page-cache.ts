import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { notFound } from 'next/navigation';
import { officialStopGuide } from '@/lib/busDirectory';
import { alternativeForLine } from '@/lib/istanbulLineAlternatives';
import { createStopPageSource, IettStaticSourceError } from '@/lib/iett-static/source';
import { networkRevision } from '@/lib/iett-static/network-service';
import { officialLineGuide, readLinePage, readStopPage, routeCode, stopCode } from './iett-page-data';

// Cache only validated public data. Never turn a transient package failure into a cached 404.
type RevisionKey = [code: string, revision: string];
const cachedLine = unstable_cache(([code]: RevisionKey) => readLinePage(code), ['iett-line-page-v2'], { revalidate: 300 });
export const lineSnapshot = (code: string) => cachedLine([code, networkRevision()]);
// Only the published stop and line directory is shared. Live departures and alerts have their own lifetimes.
const pageSource = createStopPageSource();
export const loadStopPagePackage = pageSource.loadPackage;
class StopMissingFromSnapshot extends Error {}

const stopSnapshot = unstable_cache(async ([code]: RevisionKey) => {
  const data = await readStopPage(code, pageSource);
  // A new package can restore this stop before the positive cache TTL expires.
  if (data === null) throw new StopMissingFromSnapshot();
  return data;
}, ['iett-stop-page-v3'], { revalidate: 900 });

function detail<T>(parse: (slug: string) => string | null, load: (code: string) => Promise<T | null>) {
  return cache(async (slug: string) => {
    const code = parse(slug);
    if (!code) notFound();
    const data = await load(code).catch((error: unknown) => {
      if (!(error instanceof IettStaticSourceError)) throw error;
      return undefined;
    });
    if (data === null) notFound();
    return { code, data };
  });
}

export const linePage = detail(routeCode, async (code) => {
  const data = await lineSnapshot(code);
  // Leave unknown codes as null (404). A verified guide can render without a timetable.
  return data === null && (officialLineGuide(code) || alternativeForLine(code)) ? undefined : data;
});
export const stopPage = detail(stopCode, (code) => stopSnapshot([code, networkRevision()]).catch((error: unknown) => {
  if (error instanceof StopMissingFromSnapshot) return officialStopGuide(code) ? undefined : null;
  throw error;
}));
