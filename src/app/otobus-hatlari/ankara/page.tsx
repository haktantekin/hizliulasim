import type { Metadata } from 'next';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { ANKARA_BUS_PATH } from '@/lib/egoBus';
import { getEgoBusLines } from '@/services/ego-bus';
import AnkaraBusList from './AnkaraBusList';

export const metadata: Metadata = {
  title: 'Ankara Otobüs Hatları ve EGO Sefer Saatleri',
  description: 'Ankara EGO, ÖHO ve ÖTA otobüs hatlarını, hareket saatlerini ve güzergâh duraklarını bulun.',
  alternates: { canonical: ANKARA_BUS_PATH },
};

export default async function AnkaraBusIndexPage() {
  await connection();
  const lines = await getEgoBusLines().catch(() => null);

  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Ankara Otobüs Hatları</h1>
      <p className="mt-2 text-sm text-gray-600">EGO, ÖHO ve ÖTA otobüs hatları, hareket saatleri ve durakları.</p>
      <Breadcrumb className="my-4" items={[{ label: 'Otobüs Hatları', href: '/otobus-hatlari' }, { label: 'Ankara' }]} />
      {lines ? <AnkaraBusList lines={lines} /> : (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          EGO hat listesi şu anda alınamadı. Hareket saatlerine aşağıdaki resmî kaynaktan ulaşabilirsiniz.
        </p>
      )}
      <DataSourceNotice sources={['egoTimetables']} note="Hat listesi EGO Genel Müdürlüğü’nün yayımladığı hareket saatleri kataloğundan sağlanır." />
    </main>
  );
}
