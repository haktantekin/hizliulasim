import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { ADANA_BUS_PATH, adanaBusLinePath } from '@/lib/adanaBus';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { getAdanaBusLine } from '@/services/adana-bus';
import AdanaBusSourceNotice, { AdanaBusTransferDate } from '../AdanaBusSourceNotice';
import AdanaBusDetailClient from './AdanaBusDetailClient';

type Props = { params: Promise<{ hatKodu: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hatKodu } = await params;
  const line = await getAdanaBusLine(hatKodu);
  if (!line) notFound();

  return {
    title: buildCityBusDetailHeadings('Adana', line.code).title,
    description: `Adana ${line.code} (${line.name}) otobüsünün yönlere göre planlı saatleri, sıralı durakları ve haritadaki güzergâhı.`,
    alternates: { canonical: adanaBusLinePath(line.code) },
  };
}

const dayFormatter = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Europe/Istanbul' });

export default async function AdanaBusDetailPage({ params }: Props) {
  await connection();
  const { hatKodu } = await params;
  const line = await getAdanaBusLine(hatKodu);
  if (!line) notFound();

  if (hatKodu !== line.code.toLowerCase()) permanentRedirect(adanaBusLinePath(line.code));

  const weekday = dayFormatter.format(new Date());
  const initialDay = weekday === 'Sat' ? 'saturday' : weekday === 'Sun' ? 'sunday' : 'weekday';
  return (
    <main className="container mx-auto px-4 py-6">
      <div className="mb-6">
        <h1 className="mb-2 text-xl font-bold text-gray-900 md:text-2xl">
          Adana{' '}
          <span className="inline-block rounded-lg bg-brand-soft-blue px-3 py-1 text-lg text-white">{line.code}</span>
          {' '}Otobüs Hattı
        </h1>
        <p className="text-sm text-gray-600">{line.name}</p>
        <AdanaBusTransferDate value={line.updatedAt} />
      </div>
      <Breadcrumb className="mb-4" items={[
        { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
        { label: 'Adana', href: ADANA_BUS_PATH },
        { label: line.code },
      ]} />
      <AdanaBusDetailClient key={line.code} line={line} initialDay={initialDay} />
      <AdanaBusSourceNotice />
    </main>
  );
}
