import { minibusProvinces, cityMinibuses } from '@/services/cityMinibuses';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, MapPinned } from 'lucide-react';

import StructuredData from '@/components/seo/StructuredData';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { SUPPORTED_MINIBUS_CITIES } from '@/lib/minibusData';
import { ankaraMinibusLines } from '@/lib/ankaraMinibus';
import { izmirMinibusLines } from '@/lib/izmirMinibus';
import { fetchMinibusLines } from '@/services/minibus';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Minibüs Hatları',
  description: 'İllere göre minibüs, dolmuş ve taksi dolmuş hatlarını inceleyin. Güzergâhlara, duraklara ve yayımlanan sefer saatlerine ulaşın.',
  alternates: { canonical: `${SITE_URL}/minibus-hatlari` },
  openGraph: {
    title: 'Minibüs Hatları | Hızlı Ulaşım',
    description: 'İllere göre minibüs, dolmuş ve taksi dolmuş hatlarını inceleyin. Güzergâhlara, duraklara ve yayımlanan sefer saatlerine ulaşın.',
    url: `${SITE_URL}/minibus-hatlari`,
    type: 'website',
    siteName: 'Hızlı Ulaşım',
    locale: 'tr_TR',
  },
};

export default async function MinibusHatlariPage() {
  const regions = await Promise.all(minibusProvinces.map(async city=>({
    slug: city.slug, name: city.name, count: (await cityMinibuses(city)).lines.length,
  })));
  const cities = [...SUPPORTED_MINIBUS_CITIES, ...regions.sort((a,b)=>a.name.localeCompare(b.name,'tr'))];
  let istanbulLineCount: number | null = null;
  let sourceUnavailable = false;

  try {
    istanbulLineCount = (await fetchMinibusLines()).length;
  } catch (error) {
    sourceUnavailable = true;
    console.error('Minibüs ana dizini veri hatası:', error);
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <StructuredData
        id="schema-minibus-directory"
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: 'Minibüs Hatları',
          description: 'İllere göre minibüs ve taksi dolmuş hatları',
          url: `${SITE_URL}/minibus-hatlari`,
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: cities.length,
            itemListElement: cities.map((city, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              name: city.name,
              url: `${SITE_URL}/minibus-hatlari/${city.slug}`,
            })),
          },
        }}
      />

      <h1 className="text-xl font-bold text-brand-soft-blue">Minibüs Hatları</h1>
      <p className="mt-1 text-sm font-light text-gray-500">
        Minibüs ve taksi dolmuş hatlarını görmek için bir il seçin.
      </p>

      <Breadcrumb className="my-5" items={[{ label: 'Minibüs Hatları' }]} />

      {sourceUnavailable && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          İstanbul için güncel hat sayısı alınamadı. İl dizinine yine erişebilirsiniz.
        </div>
      )}

      <section aria-labelledby="minibus-cities-heading">
        <h2 id="minibus-cities-heading" className="mb-3 text-lg font-semibold text-gray-900">
          İller
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {cities.map((city) => (
            <Link
              key={city.slug}
              href={`/minibus-hatlari/${city.slug}`}
              className="group flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 transition hover:border-brand-light-blue hover:shadow-sm"
            >
              <span className="rounded-full bg-blue-50 p-3 text-brand-soft-blue">
                <MapPinned size={24} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-gray-900 group-hover:text-brand-soft-blue">
                  {city.name}
                </span>
                <span className="mt-1 block text-xs text-gray-500">
                  {'count' in city
                    ? `${city.count} hat ve güzergâh`
                    : city.slug !== 'istanbul'
                    ? `${city.slug === 'izmir' ? izmirMinibusLines.length : ankaraMinibusLines.length} minibüs hattı`
                    : istanbulLineCount === null ? 'Minibüs ve taksi dolmuş hatları' : `${istanbulLineCount} resmî hat ve güzergâh`}
                </span>
              </span>
              <ChevronRight size={18} className="text-gray-300 group-hover:text-brand-soft-blue" />
            </Link>
          ))}
        </div>
      </section>

      <DataSourceNotice
        sources={['ibbMinibus', 'dolmusla', 'izmirMinibus']}
        note="İstanbul ve İzmir hatları büyükşehir belediyelerinden, Ankara hatları topluluk katkılarıyla hazırlanan Dolmuşla’dan alınmıştır. Diğer illerdeki verilerin kapsamı ve kaynağı il sayfalarında belirtilmiştir."
      />
    </div>
  );
}

