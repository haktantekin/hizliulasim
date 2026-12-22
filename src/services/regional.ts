import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { cache } from 'react';
import type { Place, Section, Line, PathRow, Period } from '@/lib/regional';
import periods from '@/data/regional/calendars.json';

const base = 'https://raw.githubusercontent.com/haktantekin/hizliulasim/regional-data/';
type Kocaeli = {
  date: string;
  stops: Record<string, Place>;
  shapes: Record<string, [number, number][]>;
  lines: (Line & { directions: { direction: string; shape: string; ids: string[]; week: string[][] }[] })[];
};
type Catalogs = {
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
  const res = await fetch(base + name, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4200) });
  if (!res.ok) throw Error('Regional source unavailable');
  return Buffer.from(await res.arrayBuffer());
}
function decode(body: Buffer) {
  const record = JSON.parse(gunzipSync(body, { maxOutputLength: 24000000 }).toString('utf8'));
  if (!record?.counts || !Object.keys(record.counts).length) throw Error('Regional file incomplete');
  return record;
}
const readCatalog = cache(async (key: keyof Catalogs) => {
  const name = key + '.json.gz';
  try {
    return decode(await remote(name));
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
