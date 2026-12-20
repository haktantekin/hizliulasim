import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import {
  ESKISEHIR_BUS_PATH, eskisehirBusLinePath, eskisehirLineLabel,
} from '@/lib/eskisehirBus';
import { getEskisehirPilotRoutes } from '@/lib/eskisehirPilotMap';
import { getEskisehirBusLine } from '@/services/eskisehir-bus';
import EskisehirBusDetailClient from './EskisehirBusDetailClient';

type Props = { params: Promise<{ hatKodu: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hatKodu } = await params;
  const line = await getEskisehirBusLine(hatKodu);
  if (!line) notFound();
  const label = eskisehirLineLabel(line);
  return {
    title: buildCityBusDetailHeadings('Eskişehir', label).title,
    description: `Eskişehir ${label} (${line.name}) otobüsünün gidiş-dönüş hareket saatleri, durakları ve güzergâhı.`,
    alternates: { canonical: eskisehirBusLinePath(line.slug) },
  };
}

export default async function EskisehirBusDetailPage({ params }: Props) {
  await connection();
  const { hatKodu } = await params;
  const line = await getEskisehirBusLine(hatKodu);
  if (!line) notFound();
  const label = eskisehirLineLabel(line);
  const { mapRoutes, ...timetable } = line;
  const routes = mapRoutes ?? getEskisehirPilotRoutes(line.slug);

  return (
    <main className="container mx-auto px-4 py-6">
      <div className="mb-6">
        <h1 className="mb-2 text-xl font-bold text-gray-900 md:text-2xl">
          Eskişehir{' '}
          <span className="inline-block rounded-lg bg-brand-soft-blue px-3 py-1 text-lg text-white">{label}</span>
          {' '}Otobüs Hattı
        </h1>
        <p className="text-sm text-gray-600">{line.name}</p>
      </div>
      <Breadcrumb className="mb-4" items={[
        { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
        { label: 'Eskişehir', href: ESKISEHIR_BUS_PATH },
        { label },
      ]} />

      <EskisehirBusDetailClient key={line.slug} line={timetable} routes={routes} />

      <a href={line.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-4">
        Belediyenin yayımladığı {label} tarifesi
      </a>
      <DataSourceNotice sources={['eskisehirBusTimetables']} />
    </main>
  );
}
