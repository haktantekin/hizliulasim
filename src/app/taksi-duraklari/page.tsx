import Link from 'next/link';
import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import OperatorFinder from '@/components/maps/OperatorFinder';

const title = 'Taksi Durakları';
const description = 'İstanbul, İzmir ve Konya’da taksi duraklarını ilçe ve durak adına göre ara, yakınındaki durakları haritada gör ve yol tarifi al.';
const path = '/taksi-duraklari';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function TaxiPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=taksi-duraklari" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'Taksi Durakları' }]} />
      <p className="mb-4 text-sm leading-6 text-gray-700">
        İstanbul, İzmir ve Konya’da ilçe veya durak adıyla ara. Konumunu paylaşırsan durakları yakından uzağa sıralayabilirsin.
      </p>
      <OperatorFinder category="taxi" />
      <DataSourceNotice sources={['taxiIstanbul', 'taxiIzmir', 'taxiKonya']}
        note="İstanbul ve İzmir listeleri 2026, Konya merkez ilçeleri listesi 2024 tarihlidir. İstanbul’da açık adres bulunmadığı için ilçeleri koordinatlardan belirledik. Durak adlarını ve adresleri düzenledik. Anlık araç bilgisi yoktur." />
      <p className="mt-3 text-xs leading-5 text-gray-600">
        Açık veri lisansları · <a className="underline" href="https://data.ibb.gov.tr/license">İstanbul</a>, <a className="underline" href="https://acikveri.bizizmir.com/tr/license">İzmir</a> ve <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">Konya (CC BY 4.0)</a>.
        {' '}İlçe kontrolü © <a className="underline" href="https://www.openstreetmap.org/copyright">OpenStreetMap katkıcıları</a> ve <a className="underline" href="https://github.com/topografya/veri">topografya/veri</a> (ODbL).
      </p>
    </div>
  );
}
