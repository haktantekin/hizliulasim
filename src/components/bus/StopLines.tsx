import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { after } from 'next/server';
import { readIettLineFromPackage } from '@/lib/iett-static/source';
import { loadStopPagePackage } from './iett-page-cache';
import { networkRevision } from '@/lib/iett-static/network-service';
import { iettHospitalVariantParentCode } from '@/lib/iett-route-variant-codes';
import { iett19vPatterns } from './bus-route-variants';
import { describeStopLine, stopLineKey, summarizeLine, type PassingLine } from './stop-line-info';
import { stopOverview, type StopDirection } from './stop-overview';
import type { StopPageData } from './iett-page-data';
import DurakHatlarClient from './DurakHatlarClient';

// Bound cold reads at major interchanges. Additional cards request their details on demand.
const initialLineLimit = 8;

// Metadata, the platform heading and the interactive cards share the same bounded
// reads and the same timeout. No extra line requests for search engines.
export const getStopDirections = cache(async (data: StopPageData) => {
  const directions = new Map<PassingLine, StopDirection[]>();
  const result = () => ({
    overview: stopOverview(data, directions),
    info: Object.fromEntries([...directions.values()].flat().map(({ line, info }) => [stopLineKey(line), info])),
  });
  const version = data.freshness.version;
  if (!version || !data.lines.length) return result();
  const codes = [...new Set(data.lines.map(row => row.hatKodu))].slice(0, initialLineLimit);
  let pending: ReturnType<typeof loadStopPagePackage> | undefined;
  const read = unstable_cache(async (code: string) => {
    const snapshot = await (pending ??= loadStopPagePackage());
    if (snapshot.version !== version) throw new Error('Stop and line versions differ');
    const line = await readIettLineFromPackage(snapshot, code);
    if (!line) throw new Error('Line is unavailable');
    return summarizeLine(code, line.stops, line.schedules);
  }, ['stop-line-summary-v1', version, networkRevision()], { revalidate: 3600 });

  const work = Promise.all(codes.map(async code => {
    const summary = await read(code).catch(() => null);
    if (!summary) return;
    for (const line of data.lines.filter(row => row.hatKodu === code)) {
      const matches = code === iettHospitalVariantParentCode
        ? iett19vPatterns.flatMap(pattern => {
          if (pattern.direction !== line.yon || !summary.windows.some(w => w.pattern === pattern.id)) return [];
          const stop = pattern.stops.find(s => s.DURAKKODU === data.stop.SDPICARETNO);
          return stop ? [{ ...line, hatKodu: pattern.displayCode, patternId: pattern.id, sirano: stop.SIRANO }] : [];
        }) : [line];
      const resolved = matches.flatMap(match => {
        const context = describeStopLine(data.stop.SDPICARETNO, match, summary, iett19vPatterns);
        return context ? [{ line: match, info: context }] : [];
      });
      if (resolved.length) directions.set(line, resolved);
    }
  }));
  // Keep every line link in the first HTML even if a cold or missing shard takes too long.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ready = await Promise.race([work, new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), 2200);
    })]);
    if (!ready) after(async () => { await work; });
    return result();
  } finally {
    clearTimeout(timer);
  }
});

export default async function StopLines({ data }: { data: StopPageData }) {
  return <DurakHatlarClient durakKodu={data.stop.SDPICARETNO} durakAdi={data.name}
    initialData={data} initialInfo={(await getStopDirections(data)).info} />;
}
