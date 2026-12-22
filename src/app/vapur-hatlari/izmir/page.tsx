import Link from 'next/link';
import { getIzmirCatalog } from '@/services/open-transit';
import IzmirSchedule from '@/components/metro/IzmirSchedule';
import TransitMap from '@/components/maps/TransitMap';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';

export const metadata = {
  title: 'İzmir Vapur Saatleri ve İZDENİZ İskeleleri',
  description: 'İzmir vapur ve arabalı vapur kalkışlarını gün ve iskele seçerek inceleyin.',
  alternates: { canonical: '/vapur-hatlari/izmir' },
};

export default async function Page() {
  await connection();
  const { data: rail, notice } = await getIzmirCatalog();
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">İzmir Vapur Saatleri</h1>
      <Breadcrumb
        className="my-4"
        items={[{ label: 'Vapur Hatları', href: '/vapur-hatlari' }, { label: 'İzmir' }]}
      />
      <IzmirSchedule rail={rail} />
      <h2 className="mb-3 mt-6 font-bold text-brand-dark-blue">İZDENİZ iskeleleri</h2>
      <TransitMap
        label="İzmir iskele haritası"
        points={rail.piers.map((p) => ({ name: p.Adi, lat: p.Enlem, lng: p.Boylam }))}
      />
      <Link
        className="mt-4 inline-block text-sm font-semibold text-brand-dark-blue underline"
        href="/izmir-rayli-sistemler"
      >
        İZBAN, metro ve tramvay saatleri
      </Link>
      <DataSourceNotice
        sources={['izdeniz', 'izmirOpenDataLicense', 'openStreetMap']}
        note={notice + ' İZDENİZ verileri kalkış iskelesine göre düzenlenir. İptal bilgileri eksik olabilir.'}
      />
    </main>
  );
}
