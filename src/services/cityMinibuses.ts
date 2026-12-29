import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { cache } from 'react';
import type { TransitPoint } from '@/components/maps/TransitMap';
import { readTransitSnapshot } from './transitSnapshot.ts';

export const minibusProvinces = [
  { slug: 'sakarya', name: 'Sakarya', scope: 'Minibüs ve taksi dolmuş güzergâhları, haritalar ve duraklar.' },
  {
    slug: 'afyonkarahisar',
    name: 'Afyonkarahisar',
    scope: 'Hat gruplarına göre güzergâhlar ve sefer sıklıkları.',
  },
  {
    slug: 'eskisehir',
    name: 'Eskişehir',
    scope: 'Minibüs ve taksi dolmuşların gidiş ve dönüş güzergâhları.',
  },
  { slug: 'rize', name: 'Rize', scope: 'Merkez dolmuşları ve günlere göre kalkış saatleri.' },
  { slug: 'nevsehir', name: 'Nevşehir', scope: 'Ürgüp ve Mustafapaşa dolmuş saatleri.' },
  { slug: 'adiyaman', name: 'Adıyaman', scope: 'Minibüs kooperatiflerinin durakları ve konumları.' },
  {
    slug: 'konya',
    name: 'Konya',
    scope:
      'Bağımsız Konya Dolmuş rehberindeki yaklaşık saatler ve sefer sıklıkları. Yolculuk öncesinde işletmeden teyit edin.',
  },
  { slug: 'bursa', name: 'Bursa', scope: 'İznik ve Orhaneli çıkışlı minibüslerin gidiş ve dönüş saatleri.' },
  {
    slug: 'bilecik',
    name: 'Bilecik',
    scope: 'Söğüt ilçe merkezindeki dolmuş güzergâhları ve hareket bilgileri.',
  },
  { slug: 'yalova', name: 'Yalova', scope: 'Esenköy ile Yalova arasındaki mevsimlik minibüs tarifesi.' },
  {
    slug: 'samsun',
    name: 'Samsun',
    scope:
      'Şoförler Odası yalnızca hat adlarını yayımlıyor. Sefer ve durak bilgisi için odanın rehberine bakabilirsiniz.',
  },
] as const;
export type Province = (typeof minibusProvinces)[number];
export type MinibusDirection = { label: string; paths: number[][][]; stops: TransitPoint[] };
export type CityMinibus = {
  name: string;
  kind: string;
  slug: string;
  url: string;
  publisher: string;
  listing?: boolean;
  routes?: MinibusDirection[];
  notes?: string[];
  maps?: string[];
  fares?: string;
  season?: string;
  schedule?: string;
  tables?: [string, number, number][][][];
  blocks?: { title: string; rows: string[] }[];
};
type Directory = { city: string; checked: string; lines: CityMinibus[] };

export function minibusProvince(slug: string) {
  return minibusProvinces.find((c) => c.slug === slug);
}

function decode(data: Buffer, slug: string): Directory {
  const d: Directory = JSON.parse(gunzipSync(data, { maxOutputLength: 24000000 }).toString('utf8'));
  if (
    d?.city !== slug ||
    !/^\d{4}-\d{2}-\d{2}$/.test(d.checked) ||
    !Array.isArray(d.lines) ||
    !d.lines.length ||
    !d.lines.every(
      (l) =>
        l.name &&
        /^[a-z0-9-]+$/.test(l.slug) &&
        [l.url, ...(l.maps ?? []), l.schedule, l.fares].every((h) => !h || h.startsWith('https://')),
    )
  )
    throw new Error('Invalid minibus data');
  for (const line of d.lines) {
    line.name = line.name.trim();
    // The municipal page lists a missing 32S.jpg alongside the valid 32S-.jpg.
    if (slug === 'eskisehir' && line.maps) {
      line.maps = line.maps.filter((url) => !url.endsWith('/minibus-yeni2/32S.jpg'));
    }
  }
  return d;
}
export const cityMinibuses = cache(async (city: Province): Promise<Directory> => {
  const file = city.slug + '.json.gz';
  const base = 'https://raw.githubusercontent.com/haktantekin/hizliulasim/minibus-data/';
  try {
    const snapshot = readTransitSnapshot('minibus-data', file);
    if (snapshot) return decode(await snapshot, city.slug);
    const res = await fetch(base + file, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4500) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return decode(Buffer.from(await res.arrayBuffer()), city.slug);
  } catch (error) {
    console.warn('Minibüs yedek verisi kullanılıyor', city.slug, error);
    return decode(await readFile(join(process.cwd(), 'src/data/minibus-cities', file)), city.slug);
  }
});
export async function minibusPaths() {
  return (
    await Promise.all(
      minibusProvinces.map(async (city) => {
        const { lines } = await cityMinibuses(city);
        return [city.slug, ...lines.filter((l) => !l.listing).map((l) => city.slug + '/' + l.slug)];
      }),
    )
  ).flat();
}
