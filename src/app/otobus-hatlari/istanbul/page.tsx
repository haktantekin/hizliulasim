import { fetchCategoryBySlug } from '@/services/wordpress';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import Link from 'next/link';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { getIstanbulLines } from '@/services/bus-directory';
import { lineAlternatives } from '@/lib/istanbulLineAlternatives';
import { buildIettLineContextHref } from '@/lib/iett-route-variant-codes';
import { formatIettFreshness } from '@/lib/iett-static/presentation';
import BusPostsClient from '../BusPostsClient';
import StructuredData from '@/components/seo/StructuredData';
import DataSourceNotice from '@/components/ui/DataSourceNotice';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
const DEFAULT_IMAGE = 'https://cms.hizliulasim.com/wp-content/uploads/2026/02/otobus-hatlari.jpeg';
const CATEGORY_SLUG = 'otobus-hatlari';
const ISTANBUL_PATH = '/otobus-hatlari/istanbul';

export async function generateMetadata(): Promise<Metadata> {
  const category = await fetchCategoryBySlug(CATEGORY_SLUG).catch(() => null);

  if (!category) {
    return {
      title: 'İstanbul Otobüs Hatları',
      description: 'İstanbul İETT otobüs hatları, güzergahları ve sefer saatleri.',
      alternates: { canonical: `${SITE_URL}${ISTANBUL_PATH}` },
    };
  }

  const description = category.description || 'İstanbul İETT otobüs hatları, güzergahları, sefer saatleri ve canlı araç konumları.';

  return {
    title: 'İstanbul Otobüs Hatları',
    description,
    alternates: { canonical: `${SITE_URL}${ISTANBUL_PATH}` },
    openGraph: {
      title: 'İstanbul Otobüs Hatları | Hızlı Ulaşım',
      description,
      url: `${SITE_URL}${ISTANBUL_PATH}`,
      type: 'website',
      siteName: 'Hızlı Ulaşım',
      locale: 'tr_TR',
      images: [{ url: DEFAULT_IMAGE, width: 1200, height: 630, alt: 'İETT Otobüs Hatları' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: 'İstanbul Otobüs Hatları | Hızlı Ulaşım',
      description,
      images: [DEFAULT_IMAGE],
    },
  };
}

export default async function OtobusHatlariPage() {
  await connection();
  const [category, directory] = await Promise.all([
    fetchCategoryBySlug(CATEGORY_SLUG).catch(() => null),
    getIstanbulLines().catch(() => null),
  ]);
  const lines = directory?.lines ?? [];
  const description = category?.description || 'İstanbul İETT otobüs hatlarını, sefer saatlerini ve güzergâh duraklarını inceleyin.';
  const freshness = formatIettFreshness(directory?.metadata ?? null);

  return (
    <main className="container mx-auto px-4 py-6">
      <StructuredData
        id="schema-collection-otobus-hatlari"
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: 'İstanbul Otobüs Hatları',
          description,
          url: SITE_URL + ISTANBUL_PATH,
          isPartOf: { '@type': 'WebSite', name: 'Hızlı Ulaşım', url: SITE_URL },
          ...(lines.length > 0 && {
            mainEntity: {
              '@type': 'ItemList',
              numberOfItems: lines.length,
              itemListElement: lines.slice(0, 10).map(({ code, name }, i) => ({
                '@type': 'ListItem', position: i + 1, name: code + ' · ' + name,
                url: SITE_URL + buildIettLineContextHref(code),
              })),
            },
          }),
        }}
      />
      <StructuredData
        id="schema-breadcrumb-otobus-hatlari"
        data={{
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: SITE_URL },
              { '@type': 'ListItem', position: 2, name: 'Otobüs Hatları', item: `${SITE_URL}/${CATEGORY_SLUG}` },
              { '@type': 'ListItem', position: 3, name: 'İstanbul', item: `${SITE_URL}${ISTANBUL_PATH}` },
            ],
        }}
      />
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">İstanbul Otobüs Hatları</h1>
      <p className="mt-2 text-sm text-gray-600">{description}</p>
      <Breadcrumb className="my-4" items={[{ label: 'Otobüs Hatları', href: '/otobus-hatlari' }, { label: 'İstanbul' }]} />
      <Link href="/otobus-duraklari" prefetch={false} className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-4">
        İstanbul otobüs durakları
      </Link>
      {freshness && <p className="mb-3 text-xs text-gray-600">{freshness}</p>}
      {lines.length ? <BusPostsClient lines={lines} /> : (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          İETT hat listesi şu anda alınamadı. Hareket saatlerine aşağıdaki resmî kaynaktan ulaşabilirsiniz.
        </p>
      )}
      <p className="mt-4 text-sm text-gray-600">
        Eski hatlar için ulaşım seçenekleri
        {lineAlternatives.filter(item => !lines.some(line => line.code === item.code)).map(({ code }) => (
          <Link key={code} href={buildIettLineContextHref(code)} prefetch={false}
            className="ml-3 inline-flex min-h-11 items-center font-semibold text-brand-dark-blue underline underline-offset-4">
            {code}
          </Link>
        ))}
      </p>
      <DataSourceNotice
        sources={['iett', 'ibbOpenData']}
        note="Otobüs hattı, durak, sefer ve güzergâh verileri İETT ile İBB Açık Veri kaynaklarından sağlanır."
      />
    </main>
  );
}
