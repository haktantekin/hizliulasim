import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { cache } from 'react';
import type { Directory, Operator, Place, Section, Line, PathRow, Period } from '@/lib/regional';
import { isOperator } from '@/lib/regional';
import periods from '@/data/regional/calendars.json';
import { readTransitSnapshot } from './transitSnapshot.ts';

const base = 'https://raw.githubusercontent.com/haktantekin/hizliulasim/regional-data/';
type Kocaeli = {
  date: string;
  stops: Record<string, Place>;
  shapes: Record<string, [number, number][]>;
  lines: (Line & { directions: { direction: string; shape: string; ids: string[]; week: string[][] }[] })[];
};
type Catalogs = Record<Operator, Directory> & {
  kocaeli: Kocaeli;
  iskele: { date: string; bikeDate: string; piers: Place[]; bikes: Place[] };
  canakkale: { date: string; cardDate: string; stops: Place[]; cards: Place[] };
  kutahya: { date: string; routeDate: string; stops: Place[]; paths: PathRow[] };
  denizli: { date: string; cards: Place[] };
  balikesir: { date: string; stops: Place[]; paths: PathRow[] };
  balkart: { date: string; addresses: Section['addresses'] };
  balpark: { parkingDate: string; taxiDate: string; parking: Place[]; taxi: Place[] };
};
async function remote(name: string) {
  const snapshot = readTransitSnapshot('regional-data', name.split('?')[0]);
  if (snapshot) return snapshot;
  // Kocaeli exceeds the Next data cache limit after base64 encoding.
  const policy = name === 'kocaeli.json.gz' ? { cache: 'no-store' as const } : { next: { revalidate: 3600 } };
  const res = await fetch(base + name, { ...policy, signal: AbortSignal.timeout(4200) });
  if (!res.ok) throw Error('Regional source unavailable');
  return Buffer.from(await res.arrayBuffer());
}
function decode(body: Buffer) {
  const record = JSON.parse(gunzipSync(body, { maxOutputLength: 24000000 }).toString('utf8'));
  if (!record?.counts || !Object.keys(record.counts).length) throw Error('Regional file incomplete');
  return record;
}
// Share the decoded route graph and any pending refresh across requests in
// this instance. Keep serving the last successful graph during upstream errors.
let graph: { until: number; data: Promise<Kocaeli> } | undefined;
function readGraph(name: string): Promise<Kocaeli> {
  if (graph && graph.until > Date.now()) return graph.data;
  const previous = graph;
  const entry = {
    until: Date.now() + 3600000,
    data: remote(name)
      .then(decode)
      .catch(async () => {
        entry.until = Date.now() + 60000;
        if (previous) return previous.data;
        return decode(await readFile(join(process.cwd(), 'src/data/regional', name)));
      }),
  };
  graph = entry;
  entry.data.catch(() => {
    if (graph === entry) graph = undefined;
  });
  return entry.data;
}
const readCatalog = cache(async (key: keyof Catalogs) => {
  if (key === 'kocaeli') return readGraph('kocaeli.json.gz');
  const name = key + '.json.gz';
  try {
    const upgrade = key === 'manisa' || key === 'sivas';
    // Keep the hourly refresh but give the morning import a fresh cache key.
    // The daily job starts at 01:37 UTC and normally finishes before 02:00.
    const batch = new Date(Date.now() - 2 * 3600000).toISOString().slice(0, 10);
    const result = decode(await remote(isOperator(key) ? name + '?schema=5&batch=' + batch : name));
    if (upgrade && !result.groups?.[0]?.items?.some((e: { id?: string }) => e.id))
      throw Error('Outdated directory');
    if (key === 'mersin' && !result.counts.linesDetails) throw Error('Missing timetable data');
    if (
      key === 'manisa' &&
      !result.groups?.some((g: Directory['groups'][number]) =>
        g.items?.some((x) => x.id?.startsWith('belge-')),
      )
    ) {
      // Use an older table only for the same municipal file, never for a replacement.
      const fallback: Directory = decode(await readFile(join(process.cwd(), 'src/data/regional', name)));
      const docs = new Map(
        fallback.groups
          .flatMap((g) => g.items ?? [])
          .filter((x) => x.blocks?.length)
          .map((x) => [x.url, x]),
      );
      for (const group of result.groups)
        for (const row of group.items ?? []) {
          const doc = docs.get(row.url);
          if (doc && doc.name === row.name)
            Object.assign(row, { id: doc.id, blocks: doc.blocks, previousCheck: fallback.checked });
        }
    }
    return result;
  } catch {
    return decode(await readFile(join(process.cwd(), 'src/data/regional', name)));
  }
});
export function catalog<K extends keyof Catalogs>(key: K): Promise<Catalogs[K]> {
  return readCatalog(key);
}
export async function calendar(city: string): Promise<Period | undefined> {
  const bundled = periods[city as keyof typeof periods];
  if (!bundled) return;
  try {
    const period = JSON.parse((await remote('calendars.json?schema=2')).toString('utf8'))[city];
    if (
      /^\d{8}$/.test(period?.start) &&
      /^\d{8}$/.test(period?.end) &&
      period.end >= bundled.end &&
      period.start <= period.end &&
      typeof period.daily === 'boolean' &&
      typeof period.sharedWeekend === 'boolean'
    )
      return period;
  } catch {}
  return bundled;
}
export async function getSections(city: string): Promise<Section[]> {
  switch (city) {
    case 'kocaeli': {
      const [a, b] = await Promise.all([catalog('kocaeli'), catalog('iskele')]);
      return [
        { label: 'Duraklar', date: a.date, points: Object.values(a.stops) },
        { label: 'İskeleler', date: b.date, points: b.piers },
        { label: 'KOBİS', date: b.bikeDate, points: b.bikes },
      ];
    }
    case 'canakkale': {
      const a = await catalog(city);
      return [
        { label: 'Duraklar', date: a.date, points: a.stops },
        { label: 'Kent Kart', date: a.cardDate, points: a.cards },
      ];
    }
    case 'kutahya': {
      const a = await catalog(city);
      return [
        { label: 'Güzergâhlar', date: a.routeDate, paths: a.paths },
        { label: 'Duraklar', date: a.date, points: a.stops },
      ];
    }
    case 'balikesir': {
      const [a, b, c] = await Promise.all([catalog(city), catalog('balkart'), catalog('balpark')]);
      return [
        { label: 'Güzergâhlar', date: a.date, paths: a.paths },
        { label: 'Duraklar', date: a.date, points: a.stops },
        { label: 'Balkart', date: b.date, addresses: b.addresses },
        { label: 'Otoparklar', date: c.parkingDate, points: c.parking },
        { label: 'Taksi durakları', date: c.taxiDate, points: c.taxi },
      ];
    }
    case 'denizli': {
      const a = await catalog(city);
      return [{ label: 'Denizli Kart', date: a.date, points: a.cards }];
    }
    default:
      return [];
  }
}
