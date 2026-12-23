import type { Metadata } from 'next';
import Link from 'next/link';
import { Route, SquareParking } from 'lucide-react';
import ParkingFinder from '@/components/parking/ParkingFinder';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';

const title = 'Yakınımdaki Otoparklar';
const description = 'Türkiye’nin 81 ilindeki otoparkları haritada bul. İl, ilçe, tür ve ücrete göre filtrele, İSPARK tarifelerini incele ve araçla yol tarifi al.';
const path = '/otopark-ucretleri';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

const linkClass = 'inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50';

export default function OtoparkUcretleriPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/otopark-ucretleri/istanbul" prefetch={false} className={linkClass}>
            <SquareParking aria-hidden="true" className="size-4" /> İstanbul İSPARK Tarifeleri
          </Link>
          <Link href="/yol-tarifi?katman=otoparklar" prefetch={false} className={linkClass}>
            <Route aria-hidden="true" className="size-4" /> Yol Tarifi
          </Link>
        </div>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'Otoparklar' }]} />
      <ParkingFinder />
      <DataSourceNotice sources={['openStreetMap','ispark']}
        note="Otoparklar ve ilçe sınırları © OpenStreetMap katkıcıları. İSPARK tarifeleri ve doluluk bilgileri son alınan kaydı gösterir. Girişteki ücret ve kullanım koşullarını kontrol edin." />
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-brand-soft-blue underline">
        <a href="https://cms.hizliulasim.com/wp-json/hizliulasim/v1/parking">Otopark verileri (JSON)</a>
        <a href="https://github.com/topografya/veri">İlçe sınırları</a>
        <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>
      </div>
    </div>
  );
}
