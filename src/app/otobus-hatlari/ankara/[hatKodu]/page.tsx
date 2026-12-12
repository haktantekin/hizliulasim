import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { ANKARA_BUS_PATH, ankaraBusLinePath, egoTimetableUrl } from '@/lib/egoBus';
import { getEgoBusLine } from '@/services/ego-bus';
import { withEgoDepartures } from './ankaraSchedule';
import AnkaraBusDetailClient from './AnkaraBusDetailClient';

type Props = { params: Promise<{ hatKodu: string }> };

export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hatKodu } = await params;
  const line = await getEgoBusLine(hatKodu);
  if (!line) notFound();

  return {
    title: buildCityBusDetailHeadings('Ankara', line.code).title,
    description: `EGO ${line.code} (${line.name}) otobüsünün planlanan kalkış saatleri, güzergâhı, sıralı durakları ve canlı konumları.`,
    alternates: { canonical: ankaraBusLinePath(line.code) },
  };
}

export default async function AnkaraBusDetailPage({ params }: Props) {
  const { hatKodu } = await params;
  const line = await getEgoBusLine(hatKodu);
  if (!line) notFound();

  const scheduledLine = await withEgoDepartures(line);
  const headings = buildCityBusDetailHeadings('Ankara', line.code);
  return (
    <main className="container mx-auto px-4 py-6">
      <div className="mb-6">
        <div className="mb-2 flex items-center gap-3">
          <span className="rounded-lg bg-brand-soft-blue px-3 py-1 text-lg font-bold text-white">{line.code}</span>
          <h1 className="text-xl font-bold text-gray-900 md:text-2xl">{headings.line}</h1>
        </div>
        <p className="text-sm text-gray-500">{line.name}</p>
      </div>
      <Breadcrumb className="mb-4" items={[
        { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
        { label: 'Ankara', href: ANKARA_BUS_PATH },
        { label: line.code },
      ]} />

      <AnkaraBusDetailClient key={line.code} line={scheduledLine} />
      <a href={egoTimetableUrl(line.code)} target="_blank" rel="noopener noreferrer" className="mt-5 inline-block text-sm font-medium text-brand-dark-blue underline underline-offset-2">
        EGO’da {line.code} hattını aç
      </a>
      <DataSourceNotice sources={['egoTimetables', 'egoLive']} note="Planlanan hareket saatleri ve güzergâh durakları EGO Genel Müdürlüğü’nden sağlanır. Hareket saatleri ve canlı konumlar değişebilir." />
    </main>
  );
}
