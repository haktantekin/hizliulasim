import Link from 'next/link';
import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import AtmFinder from './AtmFinder';

const title = 'Yakınımdaki ATM’ler';
const description = '81 ildeki ATM noktalarını banka, il ve ilçeye göre filtrele. Yakınındaki ATM’leri haritada gör, adreslerini incele ve yol tarifi al.';
const path = '/atmler';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function HealthCentersPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=atmler" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'ATM’ler' }]} />
      <p className="mb-4 text-sm leading-6 text-gray-700">
        Banka, il ve ilçe seçerek ATM ara veya konumunu kullanarak yakından uzağa sırala.
        Aynı bankanın birbirine 30 metre yakın kayıtları gruplandı. Cihazların çalışma durumu ve erişim saatleri değişebilir.
      </p>
      <AtmFinder />
      <DataSourceNotice sources={['konyaAtms', 'openStreetMap', 'overturePlaces']}
        note="ATM noktaları farklı kaynaklardan derlendi. Banka adları ve adresler düzenlendi. Konumlar yaklaşık olabilir ve tüm cihazlar listede yer almayabilir." />
      <p className="mt-3 text-xs leading-5 text-gray-600">
        Konya Büyükşehir Belediyesi (<a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>).
        Konumlar ve sınırlar © OpenStreetMap katkıcıları (ODbL), Geofabrik ve <a href="https://github.com/topografya/veri" className="underline">topografya/veri</a>.
        Overture Maps Places 2026-12-16.0 · Meta ve Microsoft (<a className="underline" href="https://cdla.dev/permissive-2-0/">CDLA Permissive 2.0</a>),
        Foursquare (<a className="underline" href="https://www.apache.org/licenses/LICENSE-2.0">Apache 2.0</a>), AllThePlaces (CC0).
        {' '}<a className="underline" href="/api/atmler" download="hizliulasim-atmler.json">ATM verileri (JSON)</a> · <a className="underline" href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>
      </p>
    </div>
  );
}
