import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { notFound } from 'next/navigation';
import { createStopPageSource, IettStaticSourceError } from '@/lib/iett-static/source';
import { readLinePage, readStopPage, routeCode, stopCode } from './iett-page-data';

// Cache only validated public data. Never turn a transient package failure into a cached 404.
const lineSnapshot = unstable_cache((code: string) => readLinePage(code), ['iett-line-page-v2'], { revalidate: 300 });
// Only the published stop and line directory is shared. Live departures and alerts have their own lifetimes.
const pageSource = createStopPageSource();
export const loadStopPagePackage = pageSource.loadPackage;
const stopSnapshot = unstable_cache((code: string) => readStopPage(code, pageSource), ['iett-stop-page-v2'], { revalidate: 900 });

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

export const linePage = detail(routeCode, lineSnapshot);
export const stopPage = detail(stopCode, stopSnapshot);
