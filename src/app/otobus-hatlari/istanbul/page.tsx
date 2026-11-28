import { fetchCategoryBySlug, fetchCategories, fetchPosts } from '@/services/wordpress';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import BusPostsClient from '../BusPostsClient';
import StructuredData from '@/components/seo/StructuredData';
import DataSourceNotice from '@/components/ui/DataSourceNotice';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
const DEFAULT_IMAGE = 'https://cms.hizliulasim.com/wp-content/uploads/2026/02/otobus-hatlari.jpeg';
const CATEGORY_SLUG = 'otobus-hatlari';
const ISTANBUL_PATH = '/otobus-hatlari/istanbul';

export async function generateMetadata(): Promise<Metadata> {
  const category = await fetchCategoryBySlug(CATEGORY_SLUG);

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
  const category = await fetchCategoryBySlug(CATEGORY_SLUG);
  if (!category) notFound();

  const [allCategories, initialPosts] = await Promise.all([
    fetchCategories(),
    fetchPosts({ categoryId: category.id, per_page: 20, orderby: 'title', order: 'asc' }),
  ]);

  const subCategories = allCategories.filter(c => c.parentId === category.id);

  return (
    <>
      <StructuredData
        id={`schema-collection-${category.slug}`}
        data={{
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: 'İstanbul Otobüs Hatları',
            description: category.description || `${category.name} kategorisindeki yazılar`,
            url: `${SITE_URL}${ISTANBUL_PATH}`,
            isPartOf: { '@type': 'WebSite', name: 'Hızlı Ulaşım', url: SITE_URL },
            ...(initialPosts.length > 0 && {
              mainEntity: {
                '@type': 'ItemList',
                numberOfItems: initialPosts.length,
                itemListElement: initialPosts.slice(0, 10).map((post, i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  url: (() => {
                    const catId = post.categoryIds?.[0];
                    const cat = catId ? allCategories.find(c => c.id === catId) : null;
                    const parent = cat?.parentId ? allCategories.find(c => c.id === cat.parentId) : null;
                    if (parent && cat) return `${SITE_URL}/${parent.slug}/${cat.slug}/${post.slug}`;
                    if (cat) return `${SITE_URL}/${cat.slug}/${post.slug}`;
                    return `${SITE_URL}/${CATEGORY_SLUG}/${post.slug}`;
                  })(),
                  name: post.title,
                })),
              },
            }),
        }}
      />
      <StructuredData
        id={`schema-breadcrumb-${category.slug}`}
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
      <BusPostsClient
        category={category}
        allCategories={allCategories}
        subCategories={subCategories}
        initialPosts={initialPosts}
      />
      <div className="container mx-auto px-4 pb-6">
        <DataSourceNotice
          sources={['iett', 'ibbOpenData']}
          note="Otobüs hattı, durak, sefer ve güzergâh verileri İETT ile İBB Açık Veri kaynaklarından sağlanır."
        />
      </div>
    </>
  );
}
