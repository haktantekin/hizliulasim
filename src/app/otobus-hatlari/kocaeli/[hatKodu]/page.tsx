import { connection } from 'next/server';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { catalog } from '@/services/regional';
import { kocaeliPath, displayDate, scheduleUrl } from '@/lib/regional';
import { kocaeliSchedule } from '@/lib/kocaeliSchedule';
import GaziantepDetail from '../../gaziantep/[hatKodu]/GaziantepDetail';
import verifiedTen from '@/data/regional/line10.json';

type Props = { params: Promise<{ hatKodu: string }> };
const getLine = cache(async (slug: string) => {
  const data = await catalog('kocaeli');
  const line = data.lines.find((x) => x.slug === slug);
  if (!line) notFound();
  return { data, line };
});
export async function generateMetadata({ params }: Props) {
  const { line } = await getLine((await params).hatKodu);
  return {
    title: 'Kocaeli ' + line.code + ' ' + line.mode + ' Hattı – Saatleri ve Durakları',
    description: line.name + ' güzergâhı ve planlı seferler.',
    alternates: { canonical: kocaeliPath + '/' + line.slug },
  };
}
export default async function Page({ params }: Props) {
  await connection();
  const { line, data } = await getLine((await params).hatKodu);
  const url = scheduleUrl(line);
  let schedule: ReturnType<typeof kocaeliSchedule>;
  if (line.mode === 'Otobüs' || line.mode === 'Tramvay') {
    try {
      const response = await fetch(url, { next: { revalidate: 21600 }, signal: AbortSignal.timeout(3500) });
      if (response.ok) schedule = kocaeliSchedule(await response.text(), line.code);
    } catch {}
  }
  if (!schedule && line.code === '10' && data.date <= verifiedTen.date.split('.').reverse().join('-'))
    schedule = verifiedTen;
  const directions = line.directions.map((d) => {
    const table = schedule?.rows[Number(d.direction)];
    const matches =
      table &&
      table.stops.slice(0, 4).some((x) => d.ids.slice(0, 4).includes(x)) &&
      table.stops.slice(-4).some((x) => d.ids.slice(-4).includes(x));
    const ids = matches && table.stops.every((x) => data.stops[x]) ? table.stops : d.ids;
    return {
      stops: ids.map((code, i) => {
        const p = data.stops[code];
        return { name: p.name, latitude: p.lat, longitude: p.lng, code, order: i + 1 };
      }),
      shape: data.shapes[d.shape] || [],
      week: matches ? table.week : d.week,
      verified: !!matches,
    };
  });
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">
        Kocaeli{' '}
        <span className="rounded-lg bg-brand-soft-blue px-3 py-1 text-lg text-white">{line.code}</span>{' '}
        {line.mode} Hattı
      </h1>
      <p className="mt-2 text-sm text-gray-600">{line.name}</p>
      <Breadcrumb
        className="my-4"
        items={[
          { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
          { label: 'Kocaeli', href: kocaeliPath },
          { label: line.code },
        ]}
      />
      <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
        {directions.every((d) => d.verified)
          ? schedule!.date + ' tarihli belediye tarifesi. '
          : 'GTFS kaynak tarihi ' + displayDate(data.date) + '. Bazı saatler eksik veya değişmiş olabilir. '}
        <a className="font-semibold underline" href={url}>
          Belediyede kontrol et
        </a>
      </p>
      <GaziantepDetail key={line.slug} city="Kocaeli" code={line.code} directions={directions} bus={false} />
      <p className="mt-5 text-sm text-brand-dark-blue">
        <a href="https://ulasav.csb.gov.tr/dataset/41-toplu-ulasim-gtfs-verisi" className="underline">
          Kocaeli Büyükşehir Belediyesi · GTFS
        </a>{' '}
        ·{' '}
        <a className="underline" href="https://veri.kocaeli.bel.tr/tr/license">
          Açık veri lisansı
        </a>
      </p>
    </main>
  );
}
