import Image from 'next/image';
import Link from 'next/link';
import { getDummyImageForCategory } from '@/lib/getDummyImage';
import { fetchCategories, fetchPosts } from '@/services/wordpress';
import { formatTrDateTime } from '@/lib/dateTime';

export default async function AvmPostsRow() {
  try {
    const categories = await fetchCategories();
    const avmler = categories.find(category => category.slug === 'avmler');

    if (!avmler) return null;

    const posts = await fetchPosts({
      categoryId: avmler.id,
      per_page: 10,
      page: 1,
      orderby: 'date',
      order: 'desc',
    });

    if (!posts.length) return null;

    const parentCategory = avmler.parentId
      ? categories.find(category => category.id === avmler.parentId)
      : undefined;
    const categoryHref = parentCategory
      ? `/${parentCategory.slug}/${avmler.slug}`
      : `/${avmler.slug}`;
    const fallbackImage = (title: string) => getDummyImageForCategory(avmler.slug, title);

    return (
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-soft-blue">AVM&apos;ler</h2>
          <Link
            href={categoryHref}
            className="text-sm font-medium text-brand-orange transition-opacity hover:opacity-80"
          >
            Tüm AVM rehberleri
          </Link>
        </div>

        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2">
          {posts.slice(0, 10).map(post => {
            const fallback = fallbackImage(post.title);
            const imageUrl = post.featuredImage?.url || fallback?.url;
            const imageAlt = post.featuredImage?.alt || fallback?.alt || post.title;
            const href = `${categoryHref}/${post.slug}`;

            return (
              <Link
                key={post.id}
                href={href}
                className="min-w-[270px] max-w-[270px] snap-start overflow-hidden rounded-xl bg-white shadow-[0_6px_6px_-6px_rgba(15,23,42,0.28)] transition-shadow hover:shadow-[0_10px_10px_-10px_rgba(15,23,42,0.38)]"
              >
                <div className="relative h-36 w-full bg-white">
                  {imageUrl ? (
                    <Image
                      src={imageUrl}
                      alt={imageAlt}
                      fill
                      className="object-contain"
                      sizes="270px"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-gray-400">
                      Görsel yok
                    </div>
                  )}
                </div>

                <div className="p-3">
                  <h3 className="line-clamp-2 min-h-[2.6rem] text-base font-semibold text-gray-800">
                    {post.title}
                  </h3>
                  <p className="mt-2 text-xs text-gray-400">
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
    console.error('Error in AvmPostsRow:', error);
    return null;
  }
}
