import Link from 'next/link';
import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import OperatorFinder from '@/components/maps/OperatorFinder';

const title = 'Kütüphaneler';
const description = 'Yakınındaki kütüphaneleri il, ilçe ve türe göre ara. Halk, çocuk ve üniversite kütüphanelerini haritada gör ve yol tarifi al.';
const path = '/yakindaki-kutuphaneler';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function LibraryPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=yakindaki-kutuphaneler" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'Kütüphaneler' }]} />
      <p className="mb-4 text-sm leading-6 text-gray-700">
        80 ildeki kütüphaneleri haritada bul. Konumunu paylaşırsan listeyi yakından uzağa sıralayabilirsin.
        {' '}<Link href="/ulasim-rehberi/kutuphaneler" className="font-semibold underline">Kütüphane ulaşım rehberleri</Link>
      </p>
      <OperatorFinder category="library" />
      <DataSourceNotice sources={['libraryIstanbul', 'libraryIzmir', 'libraryKonya', 'librarySelcuklu', 'openStreetMap', 'overturePlaces']}
        note="Liste tüm kütüphaneleri kapsamaz. Konumlar yaklaşık olabilir. Türleri adlardan belirledik. Üniversite ve kurum kütüphanelerinde giriş kısıtlı olabilir. Gitmeden önce çalışma saatlerini ve ziyaret koşullarını kontrol et." />
      <p className="mt-3 text-sm text-brand-dark-blue">
        <a href="https://kygm.ktb.gov.tr/TR-275542/kutuphanelerimizin-iletisim-bilgileri.html" target="_blank" rel="noopener noreferrer" className="underline">Kültür ve Turizm Bakanlığı kütüphane iletişim rehberi</a>
      </p>
      <p className="mt-3 text-xs leading-5 text-gray-600">
        Adlar ve adresler düzenlendi, yakın kayıtlar gruplandı. Belediye açık veri lisansları · <a className="underline" href="https://data.ibb.gov.tr/license">İstanbul</a>, <a className="underline" href="https://acikveri.bizizmir.com/tr/license">İzmir</a> ve <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">Konya ve Selçuklu (CC BY 4.0)</a>.
        {' '}Konumlar ve sınırlar © <a href="https://www.openstreetmap.org/copyright" className="underline">OpenStreetMap katkıcıları</a>, Geofabrik ve <a href="https://github.com/topografya/veri" className="underline">topografya/veri</a>.
        {' '}Overture Maps Places 2026-12-16.0 · Meta (<a className="underline" href="https://cdla.dev/permissive-2-0/">CDLA Permissive 2.0</a>),
        Foursquare (<a className="underline" href="https://www.apache.org/licenses/LICENSE-2.0">Apache 2.0</a>), AllThePlaces (CC0).
        {' '}<a className="underline" href="/api/yakindaki-kutuphaneler" download="hizliulasim-kutuphaneler.json">Kütüphane verileri (JSON)</a> · <a className="underline" href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>
      </p>
    </div>
  );
}
