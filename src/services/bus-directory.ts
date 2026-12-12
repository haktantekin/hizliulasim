import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { getIett19vPatterns, hospitalRouteName } from '@/components/bus/bus-route-variants';
import { groupIstanbulStops, istanbulLineSlug } from '@/lib/busDirectory';
import { iettHospitalVariantCode, iettHospitalVariantParentCode } from '@/lib/iett-route-variant-codes';
import { loadIettStaticDirectory } from '@/lib/iett-static/source';
import { getStaticHatlar, getStaticSchedules } from './iett-static';

export const getIstanbulLines = cache(unstable_cache(async () => {
  const { data, metadata } = await getStaticHatlar({});
  const lines = data
    .filter(({ SHATKODU }) => istanbulLineSlug(SHATKODU))
    .map(({ SHATKODU: code, SHATADI: name }) => ({ code, name }));
  // 19V-1 uses a subset of 19V trips. Never promote it from a stale WP post alone.
  if (lines.some(({ code }) => code === iettHospitalVariantParentCode)
    && !lines.some(({ code }) => code === iettHospitalVariantCode)) {
    const trips = await getStaticSchedules(iettHospitalVariantParentCode).catch(() => null);
    if (trips && trips.metadata.version === metadata.version && getIett19vPatterns(iettHospitalVariantCode, trips.data).length) {
      lines.push({ code: iettHospitalVariantCode, name: hospitalRouteName });
    }
  }
  const order = new Intl.Collator('tr-TR', { numeric: true });
  lines.sort((a, b) => order.compare(a.code, b.code));
  return { lines, metadata };
}, ['iett-directory-lines-v1'], { revalidate: 300 }));

export const getStopGroups = cache(unstable_cache(async () => {
  const directory = await loadIettStaticDirectory();
  const groups = groupIstanbulStops(directory.data.stops);
  if (!groups.length) throw new Error('İETT durak dizini boş.');
  return groups;
}, ['iett-directory-stops-v1'], { revalidate: 300 }));

export async function articleLineCodes(content: string): Promise<ReadonlySet<string> | undefined> {
  if (!content.includes('/otobus-hatlari/')) return undefined;
  const directory = await getIstanbulLines().catch(() => undefined);
  if (!directory?.lines.length || directory.metadata.source === 'previous') return undefined;
  return new Set(directory.lines.map(({ code }) => code.toLowerCase()));
}
