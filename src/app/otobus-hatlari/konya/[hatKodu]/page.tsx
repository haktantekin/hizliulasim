import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { KONYA_BUS_PATH, konyaBusLinePath } from '@/lib/konyaBus';
import { formatIstanbulTimeInput } from '@/lib/transit/planner-time';
import { getKonyaBusLine } from '@/services/konya-bus';
import KonyaBusSourceNotice, { KonyaBusSourceDate } from '../KonyaBusSourceNotice';
import KonyaBusDetailClient from './KonyaBusDetailClient';

type Props = { params: Promise<{ hatKodu: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hatKodu } = await params;
  const line = await getKonyaBusLine(hatKodu);
  if (!line) notFound();

  return {
    title: buildCityBusDetailHeadings('Konya', line.code).title,
    description: `Konya ${line.code} (${line.name}) otobüsünün yönlere göre planlanan saatleri, güzergâhı ve sıralı durakları.`,
    alternates: { canonical: konyaBusLinePath(line.code) },
  };
}

export default async function KonyaBusDetailPage({ params }: Props) {
  await connection();
  const { hatKodu } = await params;
  const line = await getKonyaBusLine(hatKodu);
  if (!line) notFound();

  if (hatKodu !== line.code.toLowerCase()) permanentRedirect(konyaBusLinePath(line.code));

  const today = formatIstanbulTimeInput(new Date().getTime()).slice(0, 10);
  return (
    <main className="container mx-auto px-4 py-6">
      <div className="mb-6">
        <h1 className="mb-2 text-xl font-bold text-gray-900 md:text-2xl">
          Konya{' '}
          <span className="inline-block rounded-lg bg-brand-soft-blue px-3 py-1 text-lg text-white">{line.code}</span>
          {' '}Otobüs Hattı
        </h1>
        <p className="text-sm text-gray-600">{line.name}</p>
        <KonyaBusSourceDate value={line.sourceUpdatedAt} />
      </div>
      <Breadcrumb className="mb-4" items={[
        { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
        { label: 'Konya', href: KONYA_BUS_PATH },
        { label: line.code },
      ]} />
      <KonyaBusDetailClient key={`${line.code}-${today}`} line={line} today={today} />
      <KonyaBusSourceNotice />
    </main>
  );
}
