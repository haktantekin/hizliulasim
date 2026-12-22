import { guideName } from '../../../lib/articlePublication.ts';
import type { BlogCategory, BlogPost } from '../../../types/WordPress';

export const CATEGORY_POSTS_PER_PAGE = 20;

export function parseCategoryPage(value: string | string[] | undefined): number | null {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;

  const page = Number(value);
  return Number.isSafeInteger(page) ? page : null;
}

export function categoryPagePath(pathname: string, page: number): string {
  return page === 1 ? pathname : `${pathname}${pathname.includes('?') ? '&' : '?'}page=${page}`;
}

export function archiveCopy(
  category: Pick<BlogCategory, 'name' | 'description'>,
  page: number,
  posts: Pick<BlogPost, 'title'>[],
) {
  const title = page === 1 ? category.name : `${category.name} · Sayfa ${page}`;
  const examples = posts.slice(0, 2).map(post => guideName(post.title)).join(' ve ');
  const description = category.description.trim();
  if (page === 1 && description && description !== `${category.name} kategorisindeki yazılar`) {
    return { title, description };
  }
  return {
    title,
    description: examples
      ? `${title}. Bu sayfada ${examples} için ulaşım bilgilerini inceleyin.`
      : `${title} kategorisindeki ulaşım bilgilerini inceleyin.`,
  };
}
