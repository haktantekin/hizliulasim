import Image from 'next/image';
import Link from 'next/link';
import { fetchCategories, fetchPosts } from '@/services/wordpress';
import { getDummyImageForCategory } from '@/lib/getDummyImage';
import { formatTrDateTime } from '@/lib/dateTime';

function findPostCategory(
  categoryIds: number[],
  categoryMap: Map<number, { slug: string; parentId?: number }>,
  preferredParentId: number
) {
  const postCategories = categoryIds
    .map(categoryId => categoryMap.get(categoryId))
    .filter((category): category is { slug: string; parentId?: number } => Boolean(category));
  return postCategories.find(postCategory => postCategory.parentId === preferredParentId)
    ?? postCategories.find(postCategory => postCategory.parentId)
    ?? postCategories.find(postCategory => !postCategory.parentId);
}

function buildPostHref(
  postSlug: string,
  category: { slug: string; parentId?: number } | undefined,
  categoryMap: Map<number, { slug: string; parentId?: number }>
): string {
  if (!category) return '#';

  if (category.parentId) {
    const parent = categoryMap.get(category.parentId);
    if (parent) {
      return `/${parent.slug}/${category.slug}/${postSlug}`;
    }
  }

  return `/${category.slug}/${postSlug}`;
}

export default async function LatestPostsRow() {
  try {
    const categories = await fetchCategories();
    const ulasimRehberi = categories.find(c => c.slug === 'ulasim-rehberi');

    if (!ulasimRehberi) return null;

    const ulasimCategoryIds = [
      ulasimRehberi.id,
      ...categories.filter(c => c.parentId === ulasimRehberi.id).map(c => c.id),
    ];

    const posts = await fetchPosts({
      categoryIds: ulasimCategoryIds,
      per_page: 10,
      page: 1,
      orderby: 'date',
      order: 'desc',
    });

    if (!posts.length) return null;

    const categoryMap = new Map(
      categories.map(c => [c.id, { slug: c.slug, parentId: c.parentId }])
    );

    return (
      <section>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 sm:mb-3">
          <h2 className="text-sm font-bold text-brand-soft-blue sm:text-lg">Nasıl Gidilir Rehberi</h2>
          <Link
            href="/ulasim-rehberi"
            className="inline-flex min-h-9 items-center text-xs font-medium text-brand-orange transition-opacity hover:opacity-80 sm:min-h-0 sm:text-sm"
          >
            Tüm ulaşım rehberleri
          </Link>
        </div>

        <div className="flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory">
          {posts.map(post => {
            const category = findPostCategory(post.categoryIds, categoryMap, ulasimRehberi.id);
            const href = buildPostHref(post.slug, category, categoryMap);
            const fallbackImage = getDummyImageForCategory(category?.slug, post.title);
            const imageUrl = post.featuredImage?.url || fallbackImage?.url;
            const imageAlt = post.featuredImage?.alt || fallbackImage?.alt || post.title;

            return (
              <Link
                key={post.id}
                href={href}
                className="min-w-[270px] max-w-[270px] snap-start rounded-xl border border-gray-100 bg-white shadow-sm overflow-hidden hover:shadow-md transition-shadow"
              >
                <div className="relative w-full h-36 bg-gray-100">
                  {imageUrl ? (
                    <Image
                      src={imageUrl}
                      alt={imageAlt}
                      fill
                      className="object-cover"
                      sizes="270px"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-xs text-gray-400">
                      Gorsel yok
                    </div>
                  )}
                </div>

                <div className="p-3">
                  <h3 className="text-sm font-semibold text-gray-800 line-clamp-2 min-h-[2.6rem]">
                    {post.title}
                  </h3>
                  <p className="text-xs text-gray-400 mt-2">
                    {formatTrDateTime(post.publishedAt)}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    );
  } catch (error) {
    console.error('Error in LatestPostsRow:', error);
    return null;
  }
}
