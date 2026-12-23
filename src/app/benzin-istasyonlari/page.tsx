import type { Metadata } from 'next';
import Link from 'next/link';
import { Route } from 'lucide-react';
import FuelStationFinder from '@/components/fuel/FuelStationFinder';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import { fuelPath } from '@/lib/fuelStations';

const title = 'Yakınımdaki Benzin İstasyonları';
const description = 'Türkiye’nin 81 ilindeki akaryakıt istasyonlarını haritada gör. İl, ilçe, marka ve yakıt türüne göre filtrele, en yakın istasyona araçla yol tarifi al.';

export const metadata: Metadata = {
  ...canonicalMetadata(fuelPath), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: fuelPath, type: 'website' },
};

export default function FuelStationsPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=benzin-istasyonlari" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: title }]} />
      <FuelStationFinder />
      <DataSourceNotice sources={['openStreetMap']}
        note="İstasyonlar ve ilçe sınırları © OpenStreetMap katkıcıları. Marka, çalışma saati ve yakıt türü bilgileri eksik veya değişmiş olabilir." />
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-brand-soft-blue underline">
        <a href="https://cms.hizliulasim.com/wp-json/hizliulasim/v1/fuel-stations">İstasyon verileri (JSON)</a>
        <a href="https://github.com/topografya/veri">İlçe sınırları</a>
        <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>
      </div>
    </div>
  );
}
