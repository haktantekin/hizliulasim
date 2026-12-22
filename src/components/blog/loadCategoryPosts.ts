import { cache } from 'react';
import { notFound } from 'next/navigation';
import { fetchPostsPage } from '@/services/wordpress';
import { CATEGORY_POSTS_PER_PAGE } from '@/app/[mainCategory]/[category]/categoryPagination';

export const loadCategoryPosts = cache(async (categoryId: number, page: number, tagId?: number) => {
  const result = await fetchPostsPage({
    categoryId,
    tagId,
    per_page: CATEGORY_POSTS_PER_PAGE,
    page,
    orderby: 'date',
    order: 'desc',
  });
  if (!result || (page > 1 && result.posts.length === 0)) notFound();
  return result;
});
