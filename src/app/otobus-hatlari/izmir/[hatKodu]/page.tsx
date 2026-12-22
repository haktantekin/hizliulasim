import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { IZMIR_BUS_PATH, izmirBusLinePath } from '@/lib/eshotBus';
import { formatIstanbulTimeInput } from '@/lib/transit/planner-time';
import { getEshotBusLine } from '@/services/eshot-bus';
import EshotAlerts from '@/components/bus/EshotAlerts';
import IzmirBusDetailClient from './IzmirBusDetailClient';

type Props = { params: Promise<{ hatKodu: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hatKodu } = await params;
  const line = await getEshotBusLine(hatKodu);
  if (!line) notFound();

  return {
    title: buildCityBusDetailHeadings('İzmir', line.code).title,
    description: `ESHOT ${line.code} (${line.name}) otobüsünün planlanan kalkış saatleri, güzergâhı, sıralı durakları ve canlı konumları.`,
    alternates: { canonical: izmirBusLinePath(line.code) },
  };
}

export default async function IzmirBusDetailPage({ params }: Props) {
  await connection();
  const { hatKodu } = await params;
  const line = await getEshotBusLine(hatKodu);
  if (!line) notFound();
  const today = formatIstanbulTimeInput(new Date().getTime()).slice(0, 10);
  const headings = buildCityBusDetailHeadings('İzmir', line.code);

  return (
    <main className="container mx-auto px-4 py-6">
      <div className="mb-6">
        <div className="mb-2 flex items-center gap-3">
          <span aria-hidden="true" className="rounded-lg bg-brand-soft-blue px-3 py-1 text-lg font-bold text-white">{line.code}</span>
          <h1 className="text-xl font-bold text-gray-900 md:text-2xl">{headings.line}</h1>
        </div>
        <p className="text-sm text-gray-500">{line.name}</p>
      </div>
      <Breadcrumb className="mb-4" items={[
        { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
        { label: 'İzmir', href: IZMIR_BUS_PATH },
        { label: line.code },
      ]} />
      <EshotAlerts code={line.code}/>
      <IzmirBusDetailClient key={line.code + '-' + today} line={line} today={today} />
      <DataSourceNotice
        sources={['eshotGtfs', 'eshotLive', 'eshotAlerts', 'izmirOpenDataLicense']}
        note="Planlanan kalkışlar ESHOT’un yayımladığı sefer takviminden, canlı konumlar İzmir Büyükşehir Belediyesi’nin araç servisinden alınır."
      />
    </main>
  );
}
