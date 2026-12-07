import type { Metadata } from 'next';
import { ExternalLink } from 'lucide-react';

import CityRestaurantList from '@/components/city-restaurants/CityRestaurantList';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { cityRestaurantsPath, cityRestaurantsSourceUrl, istanbulCityRestaurantsPath } from '@/lib/city-restaurants';
import { getCityRestaurants } from '@/services/city-restaurants';

export const revalidate = 300;

const title = 'İstanbul Kent Lokantaları';
const description = 'İstanbul kent lokantalarını ilçeye göre bulun, adres ve konum bilgilerini inceleyin.';
const dateFormat = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'Europe/Istanbul' });

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: istanbulCityRestaurantsPath },
  openGraph: { title, description, url: istanbulCityRestaurantsPath, type: 'website' },
};

export default async function IstanbulKentLokantalariPage() {
  const collection = await getCityRestaurants();
  const updatedAt = collection?.updatedAt ? new Date(collection.updatedAt) : null;
  const formattedDate = updatedAt && Number.isFinite(updatedAt.getTime()) ? dateFormat.format(updatedAt) : null;

  return (
    <main className="container mx-auto px-4 py-8">
      <h1 className="text-xl font-bold text-brand-soft-blue">{title}</h1>
      <p className="mt-1 text-sm text-gray-600">{description}</p>
      <Breadcrumb className="my-5" items={[{ label: 'Kent Lokantaları', href: cityRestaurantsPath }, { label: 'İstanbul' }]} />

      {collection ? (
        <CityRestaurantList restaurants={collection.restaurants} sourceUrl={collection.sourceUrl} />
      ) : (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Kent lokantalarının listesi şu anda yüklenemiyor. Lütfen daha sonra tekrar deneyin.
        </p>
      )}

      <aside aria-label="Veri kaynağı" className="mt-6 rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-sm text-gray-700">
        {formattedDate && <p className="mb-1">Verinin alındığı tarih <time dateTime={collection?.updatedAt ?? undefined} className="font-medium">{formattedDate}</time></p>}
        <a
          href={collection?.sourceUrl ?? cityRestaurantsSourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-brand-soft-blue underline underline-offset-2 hover:text-brand-dark-blue"
        >
          Resmî kent lokantaları listesi <ExternalLink size={13} aria-hidden="true" />
        </a>
      </aside>
    </main>
  );
}
