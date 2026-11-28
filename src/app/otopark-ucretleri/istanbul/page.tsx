import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import OtoparkListClient from '@/components/parking/OtoparkListClient';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
const PATH = '/otopark-ucretleri/istanbul';

export const metadata: Metadata = {
  title: 'İstanbul Otopark Ücretleri ve İSPARK Tarifeleri',
  description:
    'İstanbul İSPARK otoparkları, ücret tarifeleri, aylık abonelik fiyatları ve son kaydedilen doluluk bilgileri.',
  alternates: { canonical: PATH },
  openGraph: {
    title: 'İstanbul Otopark Ücretleri | Hızlı Ulaşım',
    description:
      'İstanbul İSPARK otoparklarını, ücret tarifelerini ve aylık abonelik fiyatlarını inceleyin.',
    url: `${SITE_URL}${PATH}`,
    type: 'website',
  },
};

export default function IstanbulOtoparkUcretleriPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <h1 className="text-xl font-bold text-gray-900">
            İstanbul Otopark Ücretleri
          </h1>
        </div>
        <p className="text-sm text-gray-500">
          İSPARK otoparklarını ilçeye göre bulun, ücret tarifelerini ve abonelik fiyatlarını inceleyin.
        </p>
      </div>

      <Breadcrumb
        className="mb-4 -mt-2"
        items={[{ label: 'Otopark Ücretleri', href: '/otopark-ucretleri' }, { label: 'İstanbul' }]}
      />

      <OtoparkListClient />

      <DataSourceNotice
        sources={['ispark']}
        note="Otopark konumu, kapasitesi, doluluk ve ücret bilgileri İSPARK kaynağından sağlanır."
      />
    </div>
  );
}
