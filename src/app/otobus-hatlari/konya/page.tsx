import type { Metadata } from 'next';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { KONYA_BUS_PATH } from '@/lib/konyaBus';
import { getKonyaBusDirectory } from '@/services/konya-bus';
import KonyaBusList from './KonyaBusList';
import KonyaBusSourceNotice, { KonyaBusSourceDate } from './KonyaBusSourceNotice';

export const metadata: Metadata = {
  title: 'Konya Otobüs Hatları ve Sefer Saatleri',
  description: 'Konya Büyükşehir Belediyesi otobüs hatlarını, planlanan sefer saatlerini, duraklarını ve güzergâhlarını inceleyin.',
  alternates: { canonical: KONYA_BUS_PATH },
};

export default async function KonyaBusIndexPage() {
  await connection();
  const directory = await getKonyaBusDirectory().catch(() => null);

  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Konya Otobüs Hatları</h1>
      <p className="mt-2 text-sm text-gray-600">Konya Büyükşehir Belediyesi otobüs hatları, planlanan kalkış saatleri ve güzergâh durakları.</p>
      {directory && <KonyaBusSourceDate value={directory.sourceUpdatedAt} />}
      <Breadcrumb className="my-4" items={[{ label: 'Otobüs Hatları', href: '/otobus-hatlari' }, { label: 'Konya' }]} />
      {directory?.lines.length ? <KonyaBusList lines={directory.lines} /> : (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Konya hat listesi şu anda alınamadı. Hat bilgilerini ATUS üzerinden inceleyebilirsiniz.
        </p>
      )}
      <KonyaBusSourceNotice />
    </main>
  );
}
