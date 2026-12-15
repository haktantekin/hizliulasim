import { fetchCategoryBySlug, fetchCategories } from '@/services/wordpress';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import MainCategoryClient from './MainCategoryClient';
import { isLegacyContentPath } from '@/lib/legacyContentPaths';
import StructuredData from '@/components/seo/StructuredData';

import { loadCategoryPosts } from '@/components/blog/loadCategoryPosts';
import { archiveCopy, CATEGORY_POSTS_PER_PAGE, categoryPagePath, parseCategoryPage } from './[category]/categoryPagination';

type PageProps = {
  params: Promise<{ mainCategory: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';

export async function generateMetadata(
  { params, searchParams }: PageProps,
): Promise<Metadata> {
  const { mainCategory } = await params;
  if (isLegacyContentPath(`/${mainCategory}`)) notFound();

  const category = await fetchCategoryBySlug(mainCategory);
  if (category && category.slug !== mainCategory) notFound();

  if (!category) {
    return {
      title: 'Kategori Bulunamadı',
      robots: { index: false, follow: false },
    };
  }

  const page = parseCategoryPage((await searchParams).page);
  if (page === null) notFound();
  const { posts } = await loadCategoryPosts(category.id, page);
  const { title, description } = archiveCopy(category, page, posts);
  const canonical = SITE_URL + categoryPagePath(`/${category.slug}`, page);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${title} | Hızlı Ulaşım`,
      description,
      url: canonical,
      type: 'website',
      siteName: 'Hızlı Ulaşım',
      locale: 'tr_TR',
    },
    twitter: {
      card: 'summary',
      title: `${title} | Hızlı Ulaşım`,
      description,
    },
  };
}

export default async function MainCategoryPage(
  { params, searchParams }: PageProps,
) {
  const { mainCategory } = await params;
  if (isLegacyContentPath(`/${mainCategory}`)) notFound();

  const category = await fetchCategoryBySlug(mainCategory);
  if (!category || category.slug !== mainCategory) notFound();

  const page = parseCategoryPage((await searchParams).page);
  if (page === null) notFound();
  const [allCategories, { posts: initialPosts, totalPages }] = await Promise.all([
    fetchCategories(),
    loadCategoryPosts(category.id, page),
  ]);
  const { title, description } = archiveCopy(category, page, initialPosts);
  const canonical = SITE_URL + categoryPagePath(`/${category.slug}`, page);
  const subCategories = allCategories.filter(c => c.parentId === category.id);

  return (
    <>
      {/* JSON-LD: CollectionPage */}
      <StructuredData
        id={`schema-collection-${category.slug}`}
        data={{
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: title,
            description,
            url: canonical,
            isPartOf: { '@type': 'WebSite', name: 'Hızlı Ulaşım', url: SITE_URL },
            ...(initialPosts.length > 0 && {
              mainEntity: {
                '@type': 'ItemList',
                numberOfItems: initialPosts.length,
                itemListElement: initialPosts.map((post, i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  url: (() => {
                    const postCategoryIds = new Set(post.categoryIds);
                    const postCategories = allCategories.filter(item => postCategoryIds.has(item.id));
                    const cat = postCategories.find(item => item.parentId === category.id)
                      ?? postCategories.find(item => item.parentId)
                      ?? postCategories.find(item => !item.parentId)
                      ?? null;
                    const parent = cat?.parentId ? allCategories.find(c => c.id === cat.parentId) : null;
                    if (parent && cat) return `${SITE_URL}/${parent.slug}/${cat.slug}/${post.slug}`;
                    if (cat) return `${SITE_URL}/${cat.slug}/${post.slug}`;
                    return `${SITE_URL}/${category.slug}/${post.slug}`;
                  })(),
                  name: post.title,
                })),
              },
            }),
        }}
      />
      {/* JSON-LD: BreadcrumbList */}
      <StructuredData
        id={`schema-breadcrumb-${category.slug}`}
        data={{
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: SITE_URL },
              { '@type': 'ListItem', position: 2, name: 'Kategoriler', item: `${SITE_URL}/kategoriler` },
              { '@type': 'ListItem', position: 3, name: title, item: canonical },
            ],
        }}
      />
      <MainCategoryClient
        key={`${category.id}-${page}`}
        page={page}
        totalPages={totalPages ?? Math.ceil(category.postCount / CATEGORY_POSTS_PER_PAGE)}
        category={category}
        allCategories={allCategories}
        subCategories={subCategories}
        initialPosts={initialPosts}
      />
    </>
  );
}
