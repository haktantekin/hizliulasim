import Link from 'next/link';
import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import OperatorFinder from '@/components/maps/OperatorFinder';

const title = 'Halk Ekmek Büfeleri';
const description = 'İstanbul ve İzmir’de Halk Ekmek büfelerini ilçe veya mahalleye göre bul, yakınındaki satış noktalarını haritada gör ve yol tarifi al.';
const path = '/halk-ekmek-bufeleri';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function BreadPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=halk-ekmek-bufeleri" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'Halk Ekmek Büfeleri' }]} />
      <p className="mb-4 text-sm leading-6 text-gray-700">
        İstanbul ve İzmir’deki Halk Ekmek büfelerini ilçe, mahalle veya büfe adıyla ara.
        Ankara için <a href="https://ekmegimnerede.ankarahalkekmek.com.tr/" className="font-semibold underline" target="_blank" rel="noopener noreferrer">Ekmeğim Nerede?</a> haritasını açabilirsin.
      </p>
      <OperatorFinder category="bread" />
      <DataSourceNotice sources={['breadIstanbul', 'breadIzmir']}
        note="Belediyelerin 2025 listeleri kullanıldı. Aynı konumdaki tekrarlar birleştirildi. İstanbul’da adres alanı mahalleyi gösterir. Saatler ve stok durumu anlık olarak izlenmiyor." />
      <p className="mt-3 text-xs leading-5 text-gray-600">
        Açık veri lisansları · <a className="underline" href="https://data.ibb.gov.tr/license">İstanbul</a> ve <a className="underline" href="https://acikveri.bizizmir.com/tr/license">İzmir</a>.
        {' '}İlçe kontrolü © <a className="underline" href="https://www.openstreetmap.org/copyright">OpenStreetMap katkıcıları</a> ve <a className="underline" href="https://github.com/topografya/veri">topografya/veri</a> (ODbL).
      </p>
    </div>
  );
}
