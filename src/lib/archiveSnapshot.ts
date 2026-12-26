import snapshot from '../data/public-archives.snapshot.json' with { type: 'json' };
import type { BlogPost } from '../types/WordPress';

// Public WP categories, tags and published post summaries, cross-checked against
// the sitemap feed on 2026-12-26. No bodies, drafts or estimated timetables.
export const archiveSnapshot = snapshot;

export function savedArchivePage(categoryId: number, page: number, size: number, tagId?: number) {
  if (!snapshot.categories.some(c => c.id === categoryId)) return null;
  if (tagId !== undefined && !snapshot.tags.some(t => t.id === tagId)) return null;
  const matches = snapshot.posts.filter(post => post.categories.includes(categoryId)
    && (tagId === undefined || post.tags.includes(tagId)));
  const total = matches.length;
  const start = (page - 1) * size;
  // A snapshot cannot prove that a page is missing.
  if (start < 0 || start >= total) return null;
  const posts = matches.slice(start, start + size).map((post): BlogPost => ({
    id: post.id, slug: post.url.split('/').at(-1)!, title: post.title,
    categoryIds: post.categories, tags: post.tags, publishedAt: post.date, modifiedAt: post.modified,
    author: { id: post.author, name: '' }, excerpt: '', content: '',
  }));
  return { posts, total, totalPages: Math.ceil(total / size) };
}
