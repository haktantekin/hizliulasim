import { cache } from 'react';
import { resolveArchiveFilters, supportsArchiveFilters } from '@/lib/archiveFilters';
import { fetchCategoryBySlug } from '@/services/wordpress';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import MainCategoryClient from './MainCategoryClient';
import { isLegacyContentPath } from '@/lib/legacyContentPaths';
import StructuredData from '@/components/seo/StructuredData';

import { loadArchiveCategories, loadArchiveTags, loadCategoryPosts } from '@/components/blog/loadCategoryPosts';
import { archiveCopy, CATEGORY_POSTS_PER_PAGE, categoryPagePath, parseCategoryPage } from './[category]/categoryPagination';

type PageProps = {
  params: Promise<{ mainCategory: string }>;
  searchParams: Promise<{ page?: string | string[]; il?: string | string[]; kategori?: string | string[] }>;
};

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';

const loadArchive = cache(async (slug: string, page: number, il: string, kategori: string) => {
  if (isLegacyContentPath('/' + slug)) notFound();
  const allCategories = await loadArchiveCategories();
  const category = allCategories.find(item => item.slug === slug && !item.parentId) ?? await fetchCategoryBySlug(slug);
  if (!category || category.slug !== slug) notFound();

  const needsFilters = supportsArchiveFilters(slug) && Boolean(il || kategori);
  const [tags, unfiltered] = await Promise.all([
    supportsArchiveFilters(slug) ? loadArchiveTags() : [],
    needsFilters ? null : loadCategoryPosts(category.id, page),
  ]);
  const subCategories = allCategories.filter(c => c.parentId === category.id);
  const filters = resolveArchiveFilters(category, subCategories, tags, { il, kategori });
  const active = Boolean(filters?.selection.il || filters?.selection.kategori);
  const results = unfiltered ?? await loadCategoryPosts(filters?.categoryId ?? category.id, page, filters?.tagId);
  const canonical = SITE_URL + categoryPagePath('/' + slug, active ? 1 : page);
  return { category, allCategories, subCategories, page, filters, active, canonical, ...results,
    ...archiveCopy(category, page, results.posts) };
});

async function readArchive({ params, searchParams }: PageProps) {
  const [{ mainCategory }, query] = await Promise.all([params, searchParams]);
  const page = parseCategoryPage(query.page);
  if (page === null) notFound();
  return loadArchive(mainCategory, page, typeof query.il === 'string' ? query.il : '',
    typeof query.kategori === 'string' ? query.kategori : '');
}

export async function generateMetadata(
  { params, searchParams }: PageProps,
): Promise<Metadata> {
  const { title, description, canonical, active } = await readArchive({ params, searchParams });

  return {
    title,
    description,
    alternates: { canonical },
    ...(active && { robots: { index: false, follow: true } }),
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
  const { title, description, category, allCategories, subCategories, page, filters, canonical,
    posts: initialPosts, totalPages, total } = await readArchive({ params, searchParams });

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
        filters={filters}
        total={total}
        totalPages={totalPages ?? Math.ceil((total ?? category.postCount) / CATEGORY_POSTS_PER_PAGE)}
        category={category}
        allCategories={allCategories}
        subCategories={subCategories}
        initialPosts={initialPosts}
      />
    </>
  );
}
