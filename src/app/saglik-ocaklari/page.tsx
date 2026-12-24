import Link from 'next/link';
import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import HealthCenterFinder from './HealthCenterFinder';

const title = 'Sağlık Ocakları ve Aile Sağlığı Merkezleri';
const description = '81 ilde sağlık ocağı ara, aile sağlığı merkezlerinin adres ve telefon bilgilerini incele. Resmî konumu bulunan merkezlere yol tarifi al.';
const path = '/saglik-ocaklari';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function HealthCentersPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=saglik-ocaklari" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'Sağlık Ocakları' }]} />
      <p className="mb-4 text-sm leading-6 text-gray-700">
        81 ildeki aile sağlığı merkezlerini (ASM) il, ilçe veya adrese göre ara.
        Listeler eksik olabilir. Gitmeden önce adresi ve hizmet durumunu merkezden teyit et.
      </p>
      <HealthCenterFinder />
      <DataSourceNotice sources={['familyHealth', 'openStreetMap', 'overturePlaces']}
        note="24 Aralık 2026 tarihli derleme. İl sağlık müdürlükleri, ASM sayfaları ve belediyelerin kayıtları birleştirildi. Harita eşleşmeleri ve yaklaşık konumlar bina girişinden farklı olabilir." />
      <p className="mt-3 text-xs leading-5 text-gray-600">
        İzmir ve Konya Büyükşehir Belediyeleri (<a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>).
        Konumlar ve sınırlar © OpenStreetMap katkıcıları (ODbL), Geofabrik ve <a href="https://github.com/topografya/veri" className="underline">topografya/veri</a>.
        Overture Maps Places 2026-12-16.0 · Meta ve Microsoft (<a className="underline" href="https://cdla.dev/permissive-2-0/">CDLA Permissive 2.0</a>),
        Foursquare (<a className="underline" href="https://www.apache.org/licenses/LICENSE-2.0">Apache 2.0</a>), AllThePlaces (CC0).
      </p>
    </div>
  );
}
