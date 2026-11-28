import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, MapPinned } from 'lucide-react';
import Breadcrumb from '@/components/ui/Breadcrumb';

const CITIES = [
  { name: 'İstanbul', href: '/otopark-ucretleri/istanbul', detail: 'İSPARK otoparkları ve ücret tarifeleri' },
];

export const metadata: Metadata = {
  title: 'Otopark Ücretleri',
  description: 'Otoparkları ve ücret tarifelerini illere göre inceleyin.',
  alternates: { canonical: '/otopark-ucretleri' },
};

export default function OtoparkUcretleriPage() {
  return (
    <main className="container mx-auto px-4 py-8">
      <h1 className="text-xl font-bold text-brand-soft-blue">Otopark Ücretleri</h1>
      <p className="mt-1 text-sm text-gray-600">Otoparkları ve ücret tarifelerini görmek için bir il seçin.</p>
      <Breadcrumb className="my-5" items={[{ label: 'Otopark Ücretleri' }]} />

      <section aria-labelledby="parking-cities-heading">
        <h2 id="parking-cities-heading" className="mb-3 text-lg font-semibold text-gray-900">İller</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {CITIES.map((city) => (
            <Link key={city.href} href={city.href} className="group flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 transition hover:border-brand-light-blue hover:shadow-sm">
              <span className="rounded-full bg-blue-50 p-3 text-brand-soft-blue"><MapPinned size={24} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-gray-900 group-hover:text-brand-soft-blue">{city.name}</span>
                <span className="mt-1 block text-xs text-gray-500">{city.detail}</span>
              </span>
              <ChevronRight size={18} aria-hidden="true" className="text-gray-300 group-hover:text-brand-soft-blue" />
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
