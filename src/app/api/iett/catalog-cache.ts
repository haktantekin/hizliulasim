import { unstable_cache } from 'next/cache';
import { IettStaticSourceError } from '../../../lib/iett-static/source.ts';
import { networkRevision } from '../../../lib/iett-static/network-service.ts';
import type { IettStaticResult } from '../../../services/iett-static.ts';

// Keep only the public, validated catalogue between deployments. Live arrival
// estimates, the user's chosen stop and subscription checks always stay fresh.
export function cacheCatalog<T>(name: string, read: (key: string) => Promise<IettStaticResult<T[]>>) {
  const load = async ([key]: [string, string]) => {
    const result = await read(key);
    return { result, checkedAt: Date.now() };
  };
  const cached = unstable_cache(load, ['iett-catalog-v1', name, process.env.IETT_STATIC_BASE_URL ?? ''], {
    revalidate: 300,
  });
  return async (key: string) => {
    if (process.env.NODE_ENV !== 'production') return read(key);
    const start = Date.now();
    try {
      const { result, checkedAt } = await cached([key, networkRevision()]);
      // An origin outage must not cause indefinitely stale route choices.
      if (Date.now() - checkedAt < 3600_000) return result;
      return read(key);
    } catch (error) {
      if (!(error instanceof IettStaticSourceError) || error.code !== 'DATA_UNAVAILABLE'
        || Date.now() - start > 3000) throw error;
      // A cold read can lose both current and previous pointers to a single
      // gateway cooldown. Wait once, then reuse a concurrent refill if any.
      await new Promise(resolve => setTimeout(resolve, 6200));
      return (await cached([key, networkRevision()])).result;
    }
  };
}
