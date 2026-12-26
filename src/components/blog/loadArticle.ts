import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { fetchCategoryBySlug, fetchPostBySlug } from '@/services/wordpress';
import { archiveSnapshot } from '@/lib/archiveSnapshot';
import { articleWithBackup } from '@/lib/publicGuides';

// Retain the last validated article across failed background refreshes.
// The emergency copy stays outside this cache, so it cannot replace a newer article.
const readPublished = unstable_cache(fetchPostBySlug, ['public-wp-article-v1'], { revalidate: 900 });
export const loadArticle = cache((slug: string) => articleWithBackup(slug, readPublished));

export const lookupChildCategory = cache(async (root: string, slug: string) => {
  // The parent archive already looked up all its child categories. Known root-level
  // articles should not depend on a second WordPress request for an unrelated taxonomy.
  if (archiveSnapshot.posts.some(item => item.url === '/' + root + '/' + slug)) return null;
  return fetchCategoryBySlug(slug);
});
