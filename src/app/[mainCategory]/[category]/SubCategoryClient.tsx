"use client";

import React, { useCallback, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { BlogCategory, BlogPost } from '../../../types/WordPress';
import PostListItem from '@/components/blog/PostListItem';
import { Search as SearchIcon } from 'lucide-react';
import { fetchPosts } from '@/services/wordpress';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { CATEGORY_POSTS_PER_PAGE, categoryPagePath } from './categoryPagination';

interface Props {
  category: BlogCategory;
  mainCategory: BlogCategory;
  initialPosts: BlogPost[];
  categoryPath: string;
  page: number;
  totalPages: number;
}

export default function SubCategoryClient({
  category,
  mainCategory,
  initialPosts,
  categoryPath,
  page,
  totalPages,
}: Props) {
  const {
    data: infiniteData,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<BlogPost[], Error>({
    queryKey: ['posts', 'category', 'infinite', category.id, page],
    queryFn: ({ pageParam }) =>
      fetchPosts({
        categoryId: category.id,
        per_page: CATEGORY_POSTS_PER_PAGE,
        page: pageParam as number,
        orderby: 'date',
        order: 'desc',
      }),
    getNextPageParam: (lastPage, _allPages, lastPageParam) => {
      const loadedPage = lastPageParam as number;
      return lastPage.length > 0 && loadedPage < totalPages ? loadedPage + 1 : undefined;
    },
    initialPageParam: page,
    initialData: { pages: [initialPosts], pageParams: [page] },
    staleTime: 1000 * 60 * 2,
    gcTime: 1000 * 60 * 5,
  });

  const categoryPosts = infiniteData?.pages.flatMap(page => page) || [];

  // Local state for category-scoped search
  const [searchTerm, setSearchTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<BlogPost[]>([]);

  // Intersection observer for infinite scroll
  const observerTarget = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      entries => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage && !searching) {
          fetchNextPage();
        }
      },
      { threshold: 0.1 },
    );

    if (observerTarget.current) {
      observer.observe(observerTarget.current);
    }

    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, searching]);

  const onSubmitSearch = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const term = searchTerm.trim();
    if (term.length < 2) return;
    setSearching(true);
    setSearchLoading(true);
    try {
      const data = await fetchPosts({ categoryId: category.id, search: term, per_page: CATEGORY_POSTS_PER_PAGE, page: 1 });
      setSearchResults(data || []);
    } catch {
      setSearchResults([]);
    } finally {
      setSearchLoading(false);
    }
  }, [category.id, searchTerm]);

  const clearSearch = useCallback(() => {
    setSearching(false);
    setSearchResults([]);
    setSearchTerm("");
  }, []);

  function buildHref(post: BlogPost): string {
    return `${categoryPath}/${post.slug}`;
  }

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Category Header */}
      <div className="mb-2">
        <h1 className="text-2xl font-bold mb-1 text-brand-soft-blue">
          {category.name}
        </h1>
        <p className="text-sm text-gray-400 mb-2 font-light">
          {category.description || `${category.name} kategorisindeki yazılar`}
        </p>
      </div>

      {/* Breadcrumb */}
      <Breadcrumb
        className="mb-4"
        items={[
          { label: 'Kategoriler', href: '/kategoriler' },
          { label: mainCategory.name, href: `/${mainCategory.slug}` },
        ]}
      />

      {/* Search Bar */}
      <div className="mt-3">
        <form onSubmit={onSubmitSearch} className="relative">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={`${category.name} içinde ara`}
            className="w-full border border-brand-light-blue rounded-full px-4 py-3 pr-28 text-gray-700 font-light placeholder-gray-500 transition-colors text-sm"
          />
          {searching && (
            <button
              type="button"
              onClick={clearSearch}
              className="absolute right-12 top-1.5 h-9 px-3 rounded-full text-gray-700 text-sm hover:bg-gray-300"
              title="Aramayı temizle"
            >
              Temizle
            </button>
          )}
          <button
            type="submit"
            aria-label="Kategori içinde ara"
            className="absolute right-1.5 top-1 h-9 w-9 rounded-full text-gray-500 flex items-center justify-center hover:opacity-90"
          >
            <SearchIcon size={18} />
          </button>
        </form>
      </div>

      {/* Posts Grid */}
      {searching ? (
        <div>
          <h2 className="text-lg font-semibold mb-3">&ldquo;{searchTerm.trim()}&rdquo; için sonuçlar</h2>
          {searchLoading && <div className="text-sm text-gray-500">Yükleniyor…</div>}
          {!searchLoading && searchResults.length === 0 && (
            <div className="text-gray-600 text-sm">Sonuç bulunamadı.</div>
          )}
          {!searchLoading && searchResults.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mt-5">
              {searchResults.map((post: BlogPost) => (
                <PostListItem
                  key={post.id}
                  post={post}
                  href={buildHref(post)}
                  categorySlug={category?.slug}
                  categoryName={category?.name}
                />
              ))}
            </div>
          )}
        </div>
      ) : !categoryPosts || categoryPosts.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-gray-500">Bu kategoride henüz gönderi bulunmuyor.</p>
          <Link
            href="/kategoriler"
            className="text-brand-soft-blue hover:text-brand-dark-blue font-medium mt-4 inline-block"
          >
            ← Kategoriler&apos;e geri dön
          </Link>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mt-5">
            {categoryPosts.map((post: BlogPost) => (
              <PostListItem
                key={post.id}
                post={post}
                href={buildHref(post)}
                categorySlug={category?.slug}
                categoryName={category?.name}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <nav aria-label="Kategori sayfaları" className="mt-6 flex justify-center gap-6">
              {page > 1 && (
                <Link href={categoryPagePath(categoryPath, page - 1)} className="font-medium text-brand-soft-blue hover:underline">
                  Önceki sayfa
                </Link>
              )}
              {page < totalPages && (
                <Link href={categoryPagePath(categoryPath, page + 1)} className="font-medium text-brand-soft-blue hover:underline">
                  Sonraki sayfa
                </Link>
              )}
            </nav>
          )}

          {/* Infinite scroll loading indicator */}
          <div ref={observerTarget} className="mt-8 flex justify-center">
            {isFetchingNextPage && (
              <div className="flex items-center gap-2">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-brand-soft-blue"></div>
                <span className="text-sm text-gray-600">Daha fazla yazı yükleniyor…</span>
              </div>
            )}
            {!hasNextPage && categoryPosts.length > 0 && (
              <p className="text-sm text-gray-500">Tüm yazılar yüklendi</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
