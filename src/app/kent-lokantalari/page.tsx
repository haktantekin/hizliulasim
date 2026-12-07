import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, MapPinned } from 'lucide-react';

import Breadcrumb from '@/components/ui/Breadcrumb';
import { cityRestaurantsPath, istanbulCityRestaurantsPath } from '@/lib/city-restaurants';

export const metadata: Metadata = {
  title: 'Kent Lokantaları',
  description: 'Kent lokantalarının adres ve konum bilgilerine il seçerek ulaşın.',
  alternates: { canonical: cityRestaurantsPath },
};

export default function KentLokantalariPage() {
  return (
    <main className="container mx-auto px-4 py-8">
      <h1 className="text-xl font-bold text-brand-soft-blue">Kent Lokantaları</h1>
      <p className="mt-1 text-sm text-gray-600">Kent lokantalarının adreslerini görmek için bir il seçin.</p>
      <Breadcrumb className="my-5" items={[{ label: 'Kent Lokantaları' }]} />

      <section aria-labelledby="restaurant-cities-heading">
        <h2 id="restaurant-cities-heading" className="mb-3 text-lg font-semibold text-gray-900">İller</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Link
            href={istanbulCityRestaurantsPath}
            className="group flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 transition hover:border-brand-light-blue hover:shadow-sm focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
          >
            <span className="rounded-full bg-blue-50 p-3 text-brand-soft-blue">
              <MapPinned size={24} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 font-semibold text-gray-900 group-hover:text-brand-soft-blue">İstanbul</span>
            <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-gray-400 group-hover:text-brand-soft-blue" />
          </Link>
        </div>
      </section>
    </main>
  );
}
