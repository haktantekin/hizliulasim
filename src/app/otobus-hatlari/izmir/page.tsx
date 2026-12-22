import Link from 'next/link';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { IZMIR_BUS_PATH } from '@/lib/eshotBus';
import { getEshotBusLines } from '@/services/eshot-bus';
import EshotAlerts from '@/components/bus/EshotAlerts';
import IzmirBusList from './IzmirBusList';

export const metadata: Metadata = {
  title: 'İzmir Otobüs Hatları ve ESHOT Sefer Saatleri',
  description: 'İzmir otobüs hatlarını, ESHOT hareket saatlerini, güzergâh duraklarını ve canlı araç konumlarını bulun.',
  alternates: { canonical: IZMIR_BUS_PATH },
};

export default async function IzmirBusIndexPage() {
  await connection();
  const lines = await getEshotBusLines().catch(() => null);

  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">İzmir Otobüs Hatları</h1>
      <p className="mt-2 text-sm text-gray-600">ESHOT hatları, planlanan kalkış saatleri ve güzergâh durakları.</p>
      <Breadcrumb className="my-4" items={[{ label: 'Otobüs Hatları', href: '/otobus-hatlari' }, { label: 'İzmir' }]} />
      <nav className="mb-4 flex flex-wrap gap-4 text-sm font-semibold text-brand-dark-blue underline">
        <Link href="/izmir-rayli-sistemler">İZBAN, metro ve tramvay</Link>
        <Link href="/vapur-hatlari/izmir">Vapur saatleri</Link>
      </nav>
      {lines?.length ? <EshotAlerts codes={lines.map(line=>line.code)}/> : null}
      {lines?.length ? <IzmirBusList lines={lines} /> : (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          ESHOT hat listesi şu anda alınamadı. Hat bilgilerine aşağıdaki resmî kaynaktan ulaşabilirsiniz.
        </p>
      )}
      <DataSourceNotice
        sources={['eshotGtfs', 'eshotAlerts', 'izmirOpenDataLicense']}
        note="Hat ve güzergâh bilgileri İzmir Büyükşehir Belediyesi ile ESHOT Genel Müdürlüğü’nün açık ulaşım verilerinden sağlanır."
      />
    </main>
  );
}
