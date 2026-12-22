import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import IstanbulFerries from './IstanbulFerries';
import { getFerryCatalog } from '@/services/open-transit';

export const metadata = {
  title: 'İstanbul Vapur Hatları ve İskele Haritası',
  description:
    'İstanbul deniz ulaşım hatlarının güzergâhlarını haritada görüntüleyin ve iskele konumlarını arayın.',
  alternates: { canonical: '/vapur-hatlari/istanbul' },
};

export default async function Page() {
  await connection();
  const { data, notice } = await getFerryCatalog();
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">İstanbul Vapur Hatları ve İskeleler</h1>
      <Breadcrumb
        className="my-4"
        items={[{ label: 'Vapur Hatları', href: '/vapur-hatlari' }, { label: 'İstanbul' }]}
      />
      <IstanbulFerries data={data} />
      <DataSourceNotice
        sources={['istanbulFerries', 'istanbulPiers', 'ibbOpenDataLicense', 'openStreetMap']}
        note={notice + ' İBB coğrafi verileri hat adına göre gruplandırıldı. İskele noktaları bağımsız bir harita katmanıdır.'}
      />
    </main>
  );
}
