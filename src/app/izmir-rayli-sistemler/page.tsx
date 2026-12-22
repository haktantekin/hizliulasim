import Link from 'next/link';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import IzmirRail from '@/components/metro/IzmirRail';
import { getIzmirCatalog } from '@/services/open-transit';

export const metadata = {
  title: 'İzmir Raylı Sistemler – İZBAN, Metro ve Tramvay',
  description:
    'İZBAN kalkış ve varış saatleri, İzmir metro ve tramvay sefer sıklıkları ve istasyon haritaları.',
  alternates: { canonical: '/izmir-rayli-sistemler' },
};
export default async function Page() {
  await connection();
  const { data: rail, notice } = await getIzmirCatalog();
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">İzmir Raylı Sistemler</h1>
      <Breadcrumb
        className="my-4"
        items={[{ label: 'Raylı Sistemler', href: '/rayli-sistemler' }, { label: 'İzmir' }]}
      />
      <nav className="mb-4 flex flex-wrap gap-4 text-sm font-semibold text-brand-dark-blue underline">
        <Link href="/vapur-hatlari/izmir">İzmir vapur saatleri</Link>
        <Link href="/otobus-hatlari/izmir">ESHOT hatları</Link>
      </nav>
      <IzmirRail rail={rail} />
      <DataSourceNotice
        sources={['izban', 'izmirMetro', 'izmirTram', 'izmirOpenDataLicense', 'openStreetMap']}
        note={notice + ' Saatler ve sıklıklar özel günlerde değişebilir.'}
      />
    </main>
  );
}
