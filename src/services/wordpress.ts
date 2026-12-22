import type { WPCategory, WPPost, WPAuthor, WPMedia, BlogCategory, BlogPost } from '../types/WordPress';
import { articleDates, articleAuthor } from '../lib/articlePublication.ts';
import { normalizeGuideLocation } from '../lib/guideLocation.ts';
import type { InternalLinkCandidate } from '../lib/internalLinking';
import type { TransitMapPoint } from '../lib/transit/points.ts';
import { coordinatesInRouteSearchArea } from '../lib/transit/route-search-area.ts';
import {
  fetchAllWordPressCategories,
  fetchWordPressJsonWithFreshRetry,
  type WordPressCategoryRecord,
} from '../lib/wordpressCategories.ts';
import { walkingRouteCities, walkingRouteCityTitle, walkingRoutesSlug } from '../lib/walkingRoutes.ts';

const API_BASE_URL = process.env.NEXT_PUBLIC_WP_API_URL || 'https://cms.hizliulasim.com/wp-json/wp/v2';
const WORDPRESS_REVALIDATE_SECONDS = 3600;
const POST_LIST_FIELDS = [
  'id',
  'date',
  'modified',
  'slug',
  'title',
  'excerpt',
  'categories',
  'author',
  'tags',
  '_links',
  '_embedded',
].join(',');
const POST_DETAIL_FIELDS = [
  'id',
  'date_gmt',
  'modified_gmt',
  'date',
  'modified',
  'slug',
  'title',
  'excerpt',
  'content',
  'categories',
  'author',
  'tags',
  'meta',
  'hizliulasim_meta',
  'yoast_head_json.description',
  '_links',
  '_embedded',
].join(',');

type WPPostSummary = Pick<
  WPPost,
  'id' | 'date' | 'modified' | 'slug' | 'title' | 'excerpt' | 'categories' | 'author' | 'tags' | '_embedded'
>;
type WPPostDetail = Pick<
  WPPost,
  | 'id'
  | 'date_gmt'
  | 'modified_gmt'
  | 'date'
  | 'modified'
  | 'slug'
  | 'title'
  | 'excerpt'
  | 'content'
  | 'categories'
  | 'author'
  | 'tags'
  | 'meta'
  | 'hizliulasim_meta'
  | '_embedded'
> & { yoast_head_json?: { description?: string } };

const isRenderedField = (value: unknown): value is { rendered: string } => (
  typeof value === 'object'
  && value !== null
  && 'rendered' in value
  && typeof value.rendered === 'string'
);

const isWPPostDetailArray = (value: unknown): value is WPPostDetail[] => (
  Array.isArray(value)
  && value.every((post) => (
    typeof post === 'object'
    && post !== null
    && 'id' in post
    && typeof post.id === 'number'
    && 'date' in post
    && typeof post.date === 'string'
    && 'modified' in post
    && typeof post.modified === 'string'
    && 'slug' in post
    && typeof post.slug === 'string'
    && 'title' in post
    && isRenderedField(post.title)
    && 'excerpt' in post
    && isRenderedField(post.excerpt)
    && 'content' in post
    && isRenderedField(post.content)
    && 'categories' in post
    && Array.isArray(post.categories)
    && post.categories.every((categoryId: unknown) => typeof categoryId === 'number')
    && 'author' in post
    && typeof post.author === 'number'
    && 'tags' in post
    && Array.isArray(post.tags)
    && post.tags.every((tagId: unknown) => typeof tagId === 'number')
  ))
);
// Minimal Page type including Yoast head json if available
type WPPage = {
  id: number;
  slug: string;
  link: string;
  title: { rendered: string };
  excerpt?: { rendered: string; protected: boolean };
  yoast_head_json?: {
    title?: string;
    description?: string;
    canonical?: string;
    og_title?: string;
    og_description?: string;
    og_type?: string;
    og_url?: string;
    og_image?: Array<{ url: string; width?: number; height?: number; alt?: string }>;
    twitter_card?: string;
    twitter_misc?: Record<string, unknown>;
    robots?: { index?: 'index' | 'noindex'; follow?: 'follow' | 'nofollow' };
  };
};
type PageSEO = {
  title?: string;
  description?: string;
  canonical?: string;
  ogImages?: Array<{ url: string; width?: number; height?: number; alt?: string }>;
  robots?: { index?: boolean; follow?: boolean };
};

// Fetch a single WP Page by slug and extract Yoast SEO info
export const fetchPageSeoBySlug = async (slug: string): Promise<PageSEO | null> => {
  try {
    const res = await fetch(`${API_BASE_URL}/pages?slug=${encodeURIComponent(slug)}`, {
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: WORDPRESS_REVALIDATE_SECONDS },
    });
    if (!res.ok) throw new Error(`HTTP error: ${res.status}`);
    const pages: WPPage[] = await res.json();
    if (!Array.isArray(pages) || pages.length === 0) return null;
    const p = pages[0];
    const y = p.yoast_head_json;
    const title = y?.title || (p.title?.rendered ? stripHtml(p.title.rendered) : undefined);
    const description = y?.description || (p.excerpt?.rendered ? stripHtml(p.excerpt.rendered) : undefined);
    const canonical = y?.canonical || p.link;
    const ogImages = y?.og_image;
    return { title, description, canonical, ogImages };
  } catch (err) {
    console.error('Error fetching page SEO:', err);
    return null;
  }
};

// Helper function to clean HTML from WordPress content
const stripHtml = (html: string): string => {
  if (typeof window !== 'undefined') {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || '';
  }
  // Server-side HTML stripping (basic)
  return html.replace(/<[^>]*>/g, '');
};

// Decode common HTML entities (numeric + named) from WP titles/excerpts
const decodeHtml = (input: string): string => {
  // Numeric entities
  let s = input.replace(/&#(x?)([0-9a-fA-F]+);/g, (_match, hex: string, code: string) => {
    const cp = hex ? parseInt(code, 16) : parseInt(code, 10);
    if (!Number.isFinite(cp)) return _match as string;
    try {
      return String.fromCharCode(cp);
    } catch {
      return _match as string;
    }
  });
  // Named entities (common subset)
  s = s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
  return s;
};

/**
 * Parse FAQ meta field from WordPress post.
 * Accepts an array of {question,answer} objects or a JSON string.
 */
const parseFaq = (raw: unknown): Array<{ question: string; answer: string }> | undefined => {
  if (!raw) return undefined;
  let items: unknown[] = [];
  if (typeof raw === 'string') {
    try { items = JSON.parse(raw); } catch { return undefined; }
  } else if (Array.isArray(raw)) {
    items = raw;
  } else {
    return undefined;
  }
  const result = items
    .filter((item): item is { question: string; answer: string } =>
      typeof item === 'object' && item !== null && 'question' in item && 'answer' in item
    )
    .map(({ question, answer }) => ({ question: String(question), answer: String(answer) }));
  return result.length > 0 ? result : undefined;
};

/**
 * Parse schema meta field from WordPress post.
 * Accepts a JSON object or a JSON string.
 */
const parseSchema = (raw: unknown): Record<string, unknown> | undefined => {
  if (!raw) return undefined;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null ? parsed : undefined;
    } catch { return undefined; }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return undefined;
};

function toBlogCategory(category: WordPressCategoryRecord): BlogCategory {
  const city = category.parent ? walkingRouteCities.find(({ cmsSlug }) => cmsSlug === category.slug) : undefined;
  const name = city ? walkingRouteCityTitle(city.name) : category.name;
  const fallbackDescription = city
    ? `${city.name} yürüyüş rotalarını, toplu taşıma bağlantılarını, mola yerlerini ve erişim bilgilerini inceleyin.`
    : `${name} kategorisindeki yazılar`;

  return {
    id: category.id,
    name,
    slug: city?.slug ?? category.slug,
    description: stripHtml(category.description) || fallbackDescription,
    postCount: category.count,
    parentId: category.parent || undefined,
  };
}

// Fetch categories from WordPress
export const fetchCategories = async (): Promise<BlogCategory[]> => {
  try {
    const isClient = typeof window !== 'undefined';
    const categories = await fetchAllWordPressCategories({
      endpoint: isClient
        ? '/api/wp/proxy?endpoint=categories'
        : `${API_BASE_URL}/categories`,
      requestInit: {
        headers: { 'Content-Type': 'application/json' },
        ...(isClient ? {} : { next: { revalidate: WORDPRESS_REVALIDATE_SECONDS } }),
      },
    });
    
    return categories
      .filter(category => category.slug !== 'uncategorized') // Remove default category
      .map(toBlogCategory);
  } catch (error) {
    console.error('Error fetching categories:', error);
    return [];
  }
};

export async function fetchArchiveTags() {
  type Term = { id: number; slug: string; name: string };
  const tags: Term[] = [];
  for (let page = 1; ; page++) {
    const batch = await fetchWordPressJsonWithFreshRetry<Term[]>({
      url: `${API_BASE_URL}/tags?per_page=100&hide_empty=true&_fields=id,name,slug&page=${page}`,
      revalidateSeconds: WORDPRESS_REVALIDATE_SECONDS,
      validate: (value): value is Term[] => Array.isArray(value) && value.every(tag =>
        Number.isSafeInteger(tag?.id) && typeof tag.slug === 'string' && typeof tag.name === 'string'),
    });
    tags.push(...batch);
    if (batch.length < 100) return tags;
  }
}

type PostListParams = {
  tagId?: number;
  categoryId?: number;
  categoryIds?: number[];
  per_page?: number;
  page?: number;
  offset?: number;
  search?: string;
  orderby?: string; // e.g., 'date'
  order?: 'asc' | 'desc';
};

// Preserve the existing list API for callers that only need posts.
export async function fetchPosts(params?: PostListParams): Promise<BlogPost[]> {
  try {
    return (await fetchPostsPage(params))?.posts ?? [];
  } catch (error) {
    console.error('Error fetching posts:', error);
    return [];
  }
}

export async function fetchPostsPage(params?: PostListParams): Promise<{
  posts: BlogPost[];
  totalPages: number | null;
  total: number | null;
} | null> {
  const queryParams = new URLSearchParams();

  const categoryIds = params?.categoryIds?.length
    ? [...new Set(params.categoryIds)].filter(Number.isFinite)
    : params?.categoryId
      ? [params.categoryId]
      : [];
  if (categoryIds.length) queryParams.append('categories', categoryIds.join(','));
  if (params?.tagId) queryParams.set('tags', String(params.tagId));
  if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
  if (params?.page) queryParams.append('page', params.page.toString());
  if (params?.offset !== undefined) queryParams.append('offset', params.offset.toString());
  if (params?.search) queryParams.append('search', params.search);
  if (params?.orderby) queryParams.append('orderby', params.orderby);
  if (params?.order) queryParams.append('order', params.order);

  // Always embed author and featured media
  queryParams.append('_embed', 'author,wp:featuredmedia');
  queryParams.append('_fields', POST_LIST_FIELDS);

  const isClient = typeof window !== 'undefined';
  let response: Response;

  if (isClient) {
    // Client-side: use local proxy to avoid CORS issues
    queryParams.append('endpoint', 'posts');
    response = await fetch(`/api/wp/proxy?${queryParams.toString()}`);
  } else {
    // Server-side: call WordPress API directly
    response = await fetch(`${API_BASE_URL}/posts?${queryParams.toString()}`, {
      headers: {
        'Content-Type': 'application/json',
      },
      next: { revalidate: WORDPRESS_REVALIDATE_SECONDS },
    });
  }

  if (response.status === 400 && (params?.page ?? 1) > 1) {
    const error = await response.json().catch(() => null);
    if (error?.code === 'rest_post_invalid_page_number') return null;
  }
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  const posts: WPPostSummary[] = await response.json();
  const total = Number(response.headers.get('X-WP-Total') ?? NaN);
  const pageCount = Number(response.headers.get('X-WP-TotalPages') ?? NaN);

  const mappedPosts = posts.map((post): BlogPost => {
    const authorData = post._embedded?.['author']?.[0] as WPAuthor;
    const featuredMedia = post._embedded?.['wp:featuredmedia']?.[0] as WPMedia;

    return {
      id: post.id,
      title: decodeHtml(stripHtml(post.title.rendered)),
      slug: post.slug,
      excerpt: decodeHtml(stripHtml(post.excerpt.rendered)),
      content: '',
      categoryIds: post.categories,
      author: {
        id: post.author,
        name: authorData?.name || 'Bilinmeyen Yazar',
        avatar: authorData?.avatar_urls?.['96'] || undefined,
      },
      publishedAt: post.date,
      modifiedAt: post.modified,
      featuredImage: featuredMedia ? {
        url: featuredMedia.source_url,
        alt: featuredMedia.alt_text || post.title.rendered,
        width: featuredMedia.media_details?.width || 800,
        height: featuredMedia.media_details?.height || 600,
      } : undefined,
      tags: post.tags,
    };
  });
  return {
    posts: mappedPosts,
    total: Number.isSafeInteger(total) && total >= 0 ? total : null,
    totalPages: Number.isSafeInteger(pageCount) && pageCount >= 0 ? pageCount : null,
  };
}

type WPInternalLinkPost = Pick<
  WPPost,
  'id' | 'slug' | 'title' | 'excerpt' | 'categories' | 'date' | 'meta' | 'hizliulasim_meta'
>;

function readPostLocation(post: Pick<WPPost, 'id' | 'meta' | 'hizliulasim_meta'>): BlogPost['location'] {
  const meta = post.hizliulasim_meta ?? post.meta;
  const readCoordinate = (value: string | string[] | undefined) => (
    Number.parseFloat(String((Array.isArray(value) ? value[0] : value) ?? ''))
  );
  const latitude = readCoordinate(meta?._hizliulasim_latitude);
  const longitude = readCoordinate(meta?._hizliulasim_longitude);
  return normalizeGuideLocation(post.id, latitude, longitude);
}

type WPGuidePost = Pick<WPPost, 'id' | 'slug' | 'title' | 'categories' | 'meta' | 'hizliulasim_meta'>;

export async function fetchTransitGuidePoints(fetchImpl = fetch): Promise<TransitMapPoint[]> {
  const requestInit = {
    headers: { Accept: 'application/json' },
    next: { revalidate: WORDPRESS_REVALIDATE_SECONDS },
    signal: AbortSignal.timeout(12_000),
  };
  const categories = await fetchAllWordPressCategories({
    endpoint: `${API_BASE_URL}/categories`, fetchImpl, requestInit,
  });
  const root = categories.find(({ slug, parent }) => slug === 'ulasim-rehberi' && parent === 0);
  if (!root) throw new Error('Guide category unavailable');

  const childCategories = categories.filter(({ parent }) => parent === root.id).sort((a, b) => a.id - b.id);
  const query = new URLSearchParams({
    categories: [root.id, ...childCategories.map(({ id }) => id)].join(','),
    status: 'publish',
    per_page: '100',
    orderby: 'id',
    order: 'asc',
    _fields: [
      'id', 'slug', 'title', 'categories',
      'hizliulasim_meta._hizliulasim_latitude', 'hizliulasim_meta._hizliulasim_longitude',
      'meta._hizliulasim_latitude', 'meta._hizliulasim_longitude',
    ].join(','),
  });
  const points = new Map<string, TransitMapPoint>();

  async function readPage(page: number, expectedCount?: number) {
    const params = new URLSearchParams(query);
    params.set('page', String(page));
    const response = await fetchImpl(`${API_BASE_URL}/posts?${params}`, requestInit);
    if (!response.ok) throw new Error(`WordPress guide page failed: ${response.status}`);
    const posts: WPGuidePost[] = await response.json();
    const totalPagesHeader = response.headers.get('X-WP-TotalPages');
    const pageCount = Number(totalPagesHeader);
    if (!Array.isArray(posts) || !totalPagesHeader || !Number.isSafeInteger(pageCount) || pageCount < 0
      || (page === 1 ? pageCount === 0 && posts.length > 0 : pageCount !== expectedCount || posts.length === 0)) {
      throw new Error('WordPress guide pagination is invalid');
    }
    return { posts, count: pageCount };
  }

  const first = await readPage(1);
  const pages = [first];
  // Keep WordPress concurrency bounded and preserve ID order.
  for (let page = 2; page <= first.count; page += 2) {
    const batch = [readPage(page, first.count)];
    if (page < first.count) batch.push(readPage(page + 1, first.count));
    pages.push(...await Promise.all(batch));
  }
  for (const { posts } of pages) {
    for (const post of posts) {
      const location = readPostLocation(post);
      if (!location || !coordinatesInRouteSearchArea(location.latitude, location.longitude)) continue;
      const name = decodeHtml(stripHtml(post.title.rendered)).trim();
      if (!name || !/^(?:[a-z0-9_-]|%[0-9a-f]{2})+$/i.test(post.slug)) continue;
      const leaf = childCategories.find(({ id }) => post.categories.includes(id));
      if (!leaf && !post.categories.includes(root.id)) continue;
      const href = leaf ? `/${root.slug}/${leaf.slug}/${post.slug}` : `/${root.slug}/${post.slug}`;
      const id = String(post.id);
      points.set(id, { ...location, id, name, href });
    }
  }

  return [...points.values()];
}

// Fetch a bounded, media-free candidate pool for server-rendered internal links.
export const fetchInternalLinkCandidates = async ({
  categoryIds,
  perPage = 60,
}: {
  categoryIds: number[];
  perPage?: number;
}): Promise<InternalLinkCandidate[]> => {
  const uniqueCategoryIds = [...new Set(categoryIds)].filter(Number.isFinite);
  if (uniqueCategoryIds.length === 0) return [];

  try {
    const queryParams = new URLSearchParams({
      categories: uniqueCategoryIds.join(','),
      per_page: String(Math.min(80, Math.max(1, perPage))),
      orderby: 'date',
      order: 'desc',
      _fields: 'id,slug,title,excerpt,categories,date,meta,hizliulasim_meta',
    });
    const response = await fetch(`${API_BASE_URL}/posts?${queryParams.toString()}`, {
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: WORDPRESS_REVALIDATE_SECONDS },
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

    const posts: WPInternalLinkPost[] = await response.json();
    return posts.map((post) => {
      const location = readPostLocation(post);

      return {
        id: post.id,
        title: decodeHtml(stripHtml(post.title.rendered)),
        slug: post.slug,
        excerpt: decodeHtml(stripHtml(post.excerpt.rendered)),
        content: '',
        categoryIds: post.categories,
        publishedAt: post.date,
        ...(location ? { location } : {}),
      };
    });
  } catch (error) {
    console.error('Error fetching internal link candidates:', error);
    return [];
  }
};

// Fetch single post by slug
export const fetchPostBySlug = async (slug: string): Promise<(BlogPost & { seoDescription: string }) | null> => {
  try {
    const queryParams = new URLSearchParams({
      slug,
      _embed: 'author,wp:featuredmedia',
      _fields: POST_DETAIL_FIELDS,
    });
    const posts = await fetchWordPressJsonWithFreshRetry<WPPostDetail[]>({
      url: `${API_BASE_URL}/posts?${queryParams.toString()}`,
      revalidateSeconds: WORDPRESS_REVALIDATE_SECONDS,
      validate: isWPPostDetailArray,
    });
    
    if (posts.length === 0) {
      return null;
    }

    const post = posts[0];
    const authorData = post._embedded?.['author']?.[0] as WPAuthor;
    const featuredMedia = post._embedded?.['wp:featuredmedia']?.[0] as WPMedia;
    const title = decodeHtml(stripHtml(post.title.rendered));
    const excerpt = decodeHtml(stripHtml(post.excerpt.rendered));
    const yoastDescription = post.yoast_head_json?.description;
    const seoDescription = typeof yoastDescription === 'string'
      ? decodeHtml(stripHtml(yoastDescription)).replace(/\s+/g, ' ').trim()
      : '';
    const excerptDescription = excerpt.replace(/\s*\[(?:&hellip;|…|\.\.\.)\]\s*$/, '').replace(/\s+/g, ' ').trim();

    const m = post.hizliulasim_meta ?? post.meta;
    const location = readPostLocation(post);
    const account = { id: post.author, name: authorData?.name || '' };
    const byline = authorData?.id === post.author && authorData.slug === 'haktan'
      ? articleAuthor(account)
      : undefined;

    return {
      id: post.id,
      title,
      slug: post.slug,
      excerpt,
      seoDescription: seoDescription || excerptDescription || title,
      content: decodeHtml(post.content.rendered),
      categoryIds: post.categories,
      author: {
        id: post.author,
        name: byline?.name || (post.author === 1 ? '' : authorData?.name || ''),
        avatar: authorData?.avatar_urls?.['96'] || undefined,
      },
      ...articleDates(post),
      featuredImage: featuredMedia ? {
        url: featuredMedia.source_url,
        alt: featuredMedia.alt_text || post.title.rendered,
        width: featuredMedia.media_details?.width || 800,
        height: featuredMedia.media_details?.height || 600,
      } : undefined,
      tags: post.tags,
      location,
      faq: parseFaq(m?._hizliulasim_faq),
      schema: parseSchema(m?._hizliulasim_schema),
    };
  } catch (error) {
    console.error('Error fetching post by slug:', error);
    throw error;
  }
};

// Fetch category by slug
export const fetchCategoryBySlug = async (slug: string): Promise<BlogCategory | null> => {
  try {
    const response = await fetch(`${API_BASE_URL}/categories?slug=${encodeURIComponent(slug)}`, {
      headers: {
        'Content-Type': 'application/json',
      },
      next: { revalidate: WORDPRESS_REVALIDATE_SECONDS },
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const categories: WPCategory[] = await response.json();
    
    if (categories.length === 0) {
      return null;
    }

    return toBlogCategory(categories[0]);
  } catch (error) {
    console.error('Error fetching category by slug:', error);
    return null;
  }
};

export async function fetchWalkingRouteCategories(categories: BlogCategory[], citySlug: string) {
  const city = walkingRouteCities.find(({ slug }) => slug === citySlug);
  if (!city) return null;

  // The general category catalogue hides terms with no published posts.
  const parent = categories.find(({ slug, parentId }) => slug === walkingRoutesSlug && !parentId)
    ?? await fetchCategoryBySlug(walkingRoutesSlug);
  if (!parent || parent.parentId) return null;

  const category = categories.find(({ slug, parentId }) => slug === citySlug && parentId === parent.id)
    ?? await fetchCategoryBySlug(city.cmsSlug);
  return category?.parentId === parent.id ? { parent, category } : null;
}
