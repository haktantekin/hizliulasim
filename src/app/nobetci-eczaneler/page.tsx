import type { Metadata } from 'next';
import Link from 'next/link';
import { Route } from 'lucide-react';
import DutyPharmacyFinder from '@/components/pharmacies/DutyPharmacyFinder';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import { dutyPharmacyFinderUrl, dutyPharmacyMapUrl } from '@/lib/transit/duty-pharmacies';

const title = 'Yakınımdaki Nöbetçi Eczaneler';
const description = 'İstanbul nöbetçi eczanelerini haritada gör, ilçeye göre filtrele veya konumuna göre en yakın eczaneyi bul ve yol tarifi al.';

export const metadata: Metadata = {
  ...canonicalMetadata(dutyPharmacyFinderUrl),
  title,
  description,
  openGraph: { title: `${title} | Hızlı Ulaşım`, description, url: dutyPharmacyFinderUrl, type: 'website' },
};

export default function DutyPharmacyFinderPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href={dutyPharmacyMapUrl} prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: title }]} />
      <DutyPharmacyFinder />
      <DataSourceNotice sources={['ibbCityMap', 'openStreetMap']}
        note="Otomatik nöbetçi eczane kayıtları İstanbul Eczacı Odası verisinden İBB Şehir Haritası üzerinden alınır." />
    </div>
  );
}
