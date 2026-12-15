import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, MapPinned } from 'lucide-react';
import StructuredData from '@/components/seo/StructuredData';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { walkingRouteCities, walkingRouteCityPath, walkingRouteCityTitle, walkingRoutesPath, walkingRoutesTitle } from '@/lib/walkingRoutes';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
const TITLE = `Türkiye’de ${walkingRoutesTitle}`;
const DESCRIPTION = 'Toplu taşımayla ulaşabileceğiniz yürüyüş rotalarını il il keşfedin. Rehberlerde mesafe, süre, mola yerleri ve erişim bilgileri yer alır.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: walkingRoutesPath },
};

export default function WalkingRoutesPage() {
  return (
    <main className="container mx-auto px-4 py-8">
      <StructuredData id="schema-walking-routes" data={{
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}${walkingRoutesPath}`,
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: walkingRouteCities.map((city, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: walkingRouteCityTitle(city.name),
            url: `${SITE_URL}${walkingRouteCityPath(city.slug)}`,
          })),
        },
      }} />
      <h1 className="text-xl font-bold text-brand-soft-blue">{TITLE}</h1>
      <p className="mt-1 text-sm text-gray-600">{DESCRIPTION}</p>
      <Breadcrumb className="my-5" items={[{ label: walkingRoutesTitle }]} />

      <section aria-labelledby="walking-cities-heading">
        <h2 id="walking-cities-heading" className="mb-3 text-lg font-semibold text-gray-900">İller</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {walkingRouteCities.map((city) => (
            <Link
              key={city.slug}
              href={walkingRouteCityPath(city.slug)}
              prefetch={false}
              className="group flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 transition hover:border-brand-light-blue hover:shadow-sm"
            >
              <span className="rounded-full bg-blue-50 p-3 text-brand-soft-blue"><MapPinned size={24} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1 font-semibold text-gray-900 group-hover:text-brand-soft-blue">{walkingRouteCityTitle(city.name)}</span>
              <ChevronRight size={18} aria-hidden="true" className="text-gray-300 group-hover:text-brand-soft-blue" />
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
