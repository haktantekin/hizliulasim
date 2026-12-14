import type { Metadata } from 'next';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { ADANA_BUS_PATH } from '@/lib/adanaBus';
import { getAdanaBusDirectory } from '@/services/adana-bus';
import AdanaBusList from './AdanaBusList';
import AdanaBusSourceNotice, { AdanaBusTransferDate } from './AdanaBusSourceNotice';

export const metadata: Metadata = {
  title: 'Adana Otobüs Hatları ve Sefer Saatleri',
  description: 'Adana Büyükşehir Belediyesi otobüs hatlarını, planlı sefer saatlerini, duraklarını ve haritadaki güzergâhlarını inceleyin.',
  alternates: { canonical: ADANA_BUS_PATH },
};

export default async function AdanaBusIndexPage() {
  await connection();
  const directory = await getAdanaBusDirectory().catch(() => null);

  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Adana Otobüs Hatları</h1>
      <p className="mt-2 text-sm text-gray-600">Adana Büyükşehir Belediyesi otobüs hatları, planlı kalkış saatleri ve güzergâh durakları.</p>
      {directory && <AdanaBusTransferDate value={directory.updatedAt} />}
      <Breadcrumb className="my-4" items={[{ label: 'Otobüs Hatları', href: '/otobus-hatlari' }, { label: 'Adana' }]} />
      {directory?.lines.length ? <AdanaBusList lines={directory.lines} /> : (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Adana hat listesi şu anda alınamadı. Hat bilgilerini belediyenin ulaşım rehberinden inceleyebilirsiniz.
        </p>
      )}
      <AdanaBusSourceNotice />
    </main>
  );
}
