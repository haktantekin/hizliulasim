import type { Metadata } from 'next';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { ESKISEHIR_BUS_PATH } from '@/lib/eskisehirBus';
import { getEskisehirBusLines } from '@/services/eskisehir-bus';
import EskisehirBusList from './EskisehirBusList';

export const metadata: Metadata = {
  title: 'Eskişehir Otobüs Hatları ve Sefer Saatleri',
  description: 'Eskişehir otobüs hatlarını numarası ve rengine göre arayın. Gidiş-dönüş saatlerini, durakları ve haritadaki güzergâhları inceleyin.',
  alternates: { canonical: ESKISEHIR_BUS_PATH },
};

export default async function EskisehirBusIndexPage() {
  await connection();
  const lines = await getEskisehirBusLines().catch(() => null);

  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Eskişehir Otobüs Hatları</h1>
      <p className="mt-2 text-sm text-gray-600">Gidiş-dönüş saatleri, duraklar ve güzergâh haritaları.</p>
      <Breadcrumb className="my-4" items={[{ label: 'Otobüs Hatları', href: '/otobus-hatlari' }, { label: 'Eskişehir' }]} />
      {lines?.length ? <EskisehirBusList lines={lines} /> : (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Eskişehir otobüs hatları şu anda alınamadı. Belediye tarifesine aşağıdaki bağlantıdan ulaşabilirsiniz.
        </p>
      )}
      <DataSourceNotice sources={['eskisehirBusTimetables']} />
    </main>
  );
}
