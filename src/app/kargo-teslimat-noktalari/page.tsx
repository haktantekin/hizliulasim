import Link from 'next/link';
import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import CargoFinder from './CargoFinder';

const title = 'Kargo ve Teslimat Noktaları';
const description = 'Yakınındaki kargo ve PTT şubelerini, teslimat noktalarını ve kargo dolaplarını il, ilçe ve firmaya göre ara. Haritada gör ve yol tarifi al.';
const path = '/kargo-teslimat-noktalari';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function CargoPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=kargo-teslimat-noktalari" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'Kargo ve Teslimat Noktaları' }]} />
      <p className="mb-4 text-sm leading-6 text-gray-700">
        78 ildeki kargo ve PTT şubelerini, teslimat noktalarını ve dolapları ara.
        Teslim alma, gönderim ve iade koşulları değişebilir. Gitmeden önce hizmeti ve giriş saatlerini firmadan teyit et.
      </p>
      <CargoFinder />
      <DataSourceNotice sources={['openStreetMap', 'overturePlaces']}
        note="Aynı firmanın 40 metre içindeki benzer kayıtları gruplandı. Konumlar yaklaşık olabilir. Liste tüm noktaları kapsamaz." />
      <p className="mt-3 text-xs leading-5 text-gray-600">
        Konumlar ve sınırlar © OpenStreetMap katkıcıları (ODbL), Geofabrik ve <a href="https://github.com/topografya/veri" className="underline">topografya/veri</a>.
        Overture Maps Places 2026-12-16.0 · Meta ve Microsoft (<a className="underline" href="https://cdla.dev/permissive-2-0/">CDLA Permissive 2.0</a>),
        Foursquare (<a className="underline" href="https://www.apache.org/licenses/LICENSE-2.0">Apache 2.0</a>), AllThePlaces (CC0).
        {' '}<a className="underline" href="/api/kargo-teslimat-noktalari" download="hizliulasim-kargo-teslimat-noktalari.json">Kargo verileri (JSON)</a> · <a className="underline" href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>
      </p>
    </div>
  );
}
