import { cache } from 'react';
import { notFound } from 'next/navigation';
import { fetchPostsPage, fetchCategoriesWithFallback, fetchArchiveTags, toBlogCategory } from '@/services/wordpress';
import { archiveSnapshot, savedArchivePage } from '@/lib/archiveSnapshot';
import { CATEGORY_POSTS_PER_PAGE } from '@/app/[mainCategory]/[category]/categoryPagination';

export const loadArchiveCategories = cache(() => fetchCategoriesWithFallback(() =>
  archiveSnapshot.categories.map(category => toBlogCategory({ ...category, description: '' }))));

export const loadArchiveTags = cache(() => fetchArchiveTags().catch(() => archiveSnapshot.tags));

export const loadCategoryPosts = cache(async (categoryId: number, page: number, tagId?: number) => {
  const result = await fetchPostsPage({
    categoryId,
    tagId,
    per_page: CATEGORY_POSTS_PER_PAGE,
    page,
    orderby: 'date',
    order: 'desc',
  }).catch((error: unknown) => {
    const saved = savedArchivePage(categoryId, page, CATEGORY_POSTS_PER_PAGE, tagId);
    if (!saved) throw error;
    return saved;
  });
  if (!result || (page > 1 && result.posts.length === 0)) notFound();
  return result;
});
