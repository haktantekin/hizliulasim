"use client";

import React, { useCallback, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { BlogCategory, BlogPost } from '../../types/WordPress';
import PostListItem from '@/components/blog/PostListItem';
import CategoryScroller from '@/components/blog/CategoryScroller';
import { Search as SearchIcon } from 'lucide-react';
import { fetchPosts } from '@/services/wordpress';
import Breadcrumb from '@/components/ui/Breadcrumb';

import CategoryPagination from '@/components/blog/CategoryPagination';
import { archiveCopy, CATEGORY_POSTS_PER_PAGE } from './[category]/categoryPagination';

interface Props {
  page: number;
  totalPages: number;
  category: BlogCategory;
  allCategories: BlogCategory[];
  subCategories: BlogCategory[];
  initialPosts: BlogPost[];
}

export default function MainCategoryClient({ category, allCategories, subCategories, initialPosts, page, totalPages }: Props) {
  const { title, description } = archiveCopy(category, page, initialPosts);
  const {
    data: infiniteData,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<BlogPost[], Error>({
    queryKey: ['posts', 'category', 'infinite', category.id, page],
    queryFn: ({ pageParam = 1 }) =>
      fetchPosts({
        categoryId: category.id,
        per_page: CATEGORY_POSTS_PER_PAGE,
        page: pageParam as number,
        orderby: 'date',
        order: 'desc',
      }),
    getNextPageParam: (lastPage, _pages, lastParam) => {
      const loaded = lastParam as number;
      return lastPage.length && loaded < totalPages ? loaded + 1 : undefined;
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
  const [activeSearchTerm, setActiveSearchTerm] = useState("");

  const {
    data: searchData,
    hasNextPage: hasNextSearchPage,
    fetchNextPage: fetchNextSearchPage,
    isFetchingNextPage: isFetchingNextSearchPage,
    isLoading: searchLoading,
  } = useInfiniteQuery<BlogPost[], Error>({
    queryKey: ['posts', 'category', 'search', 'infinite', category.id, activeSearchTerm],
    queryFn: ({ pageParam = 1 }) =>
      fetchPosts({
        categoryId: category.id,
        search: activeSearchTerm,
        per_page: CATEGORY_POSTS_PER_PAGE,
        page: pageParam as number,
        orderby: 'date',
        order: 'desc',
      }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === CATEGORY_POSTS_PER_PAGE ? allPages.length + 1 : undefined,
    initialPageParam: 1,
    enabled: searching && activeSearchTerm.length >= 2,
    staleTime: 1000 * 60 * 2,
    gcTime: 1000 * 60 * 5,
  });

  const searchResults = searchData?.pages.flatMap(page => page) || [];

  // Intersection observer for infinite scroll
  const observerTarget = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      entries => {
        if (!entries[0].isIntersecting) return;

        if (searching && hasNextSearchPage && !isFetchingNextSearchPage) {
          fetchNextSearchPage();
          return;
        }

        if (!searching && hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      },
      { threshold: 0.1 }
    );

    if (observerTarget.current) {
      observer.observe(observerTarget.current);
    }

    return () => observer.disconnect();
  }, [
    fetchNextPage,
    fetchNextSearchPage,
    hasNextPage,
    hasNextSearchPage,
    isFetchingNextPage,
    isFetchingNextSearchPage,
    searching,
  ]);

  const onSubmitSearch = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    const term = searchTerm.trim();
    if (term.length < 2) return;
    setActiveSearchTerm(term);
    setSearching(true);
  }, [searchTerm]);

  const clearSearch = useCallback(() => {
    setSearching(false);
    setActiveSearchTerm("");
    setSearchTerm("");
  }, []);

  function resolvePostCategory(post: BlogPost): BlogCategory | null {
    const postCategoryIds = new Set(post.categoryIds);
    const postCategories = allCategories.filter(item => postCategoryIds.has(item.id));

    return postCategories.find(item => item.parentId === category.id)
      ?? postCategories.find(item => item.parentId)
      ?? postCategories.find(item => !item.parentId)
      ?? null;
  }

  /** Resolve the display URL for a given post */
  function buildPostHref(post: BlogPost, postCategory = resolvePostCategory(post)): string {
    const postMainCategory = postCategory?.parentId
      ? allCategories.find(c => c.id === postCategory.parentId)
      : null;
    if (postMainCategory && postCategory?.parentId) {
      return `/${postMainCategory.slug}/${postCategory.slug}/${post.slug}`;
    }
    if (postCategory && !postCategory.parentId) {
      return `/${postCategory.slug}/${post.slug}`;
    }
    return `/${category.slug}/${post.slug}`;
  }

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Category Header */}
      <div className="mb-2">
        <h1 className="text-xl font-bold mb-1 text-brand-soft-blue">
          {title}
        </h1>
        <p className="text-sm text-gray-400 mb-2 font-light">
          {description}
        </p>
      </div>

      {/* Breadcrumb */}
      <Breadcrumb
        className="mb-4"
        items={[{ label: 'Kategoriler', href: '/kategoriler' }, { label: title }]}
      />

      {/* Search Bar scoped to this category */}
      <div className="mt-3 mb-6">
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

      {/* Sub-categories scroller */}
      {subCategories.length > 0 && (
        <CategoryScroller
          categories={subCategories}
          allCategories={allCategories}
          showCounts
          className="mt-3"
        />
      )}

      {/* Posts Grid */}
      {searching ? (
        <div>
          <h2 className="text-lg font-semibold mb-3">&ldquo;{activeSearchTerm}&rdquo; için sonuçlar</h2>
          {searchLoading && <div className="text-sm text-gray-500">Yükleniyor…</div>}
          {!searchLoading && searchResults.length === 0 && (
            <div className="text-gray-600 text-sm">Sonuç bulunamadı.</div>
          )}
          {!searchLoading && searchResults.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mt-5">
              {searchResults.map((post: BlogPost) => {
                const postCategory = resolvePostCategory(post);
                return (
                  <PostListItem
                    key={post.id}
                    archiveImage="regular"
                    post={post}
                    href={buildPostHref(post, postCategory)}
                    categorySlug={postCategory?.slug}
                    categoryName={postCategory?.name}
                    hideImage={category.slug === 'otobus-duraklari'}
                  />
                );
              })}
            </div>
          )}

          <div ref={observerTarget} className="mt-8 flex justify-center">
            {isFetchingNextSearchPage && (
              <div className="flex items-center gap-2">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-brand-soft-blue"></div>
                <span className="text-sm text-gray-600">Daha fazla yazı yükleniyor…</span>
              </div>
            )}
            {!searchLoading && !hasNextSearchPage && searchResults.length > 0 && (
              <p className="text-sm text-gray-500">Tüm yazılar yüklendi</p>
            )}
          </div>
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
            {categoryPosts.map((post: BlogPost, index) => {
              const postCategory = resolvePostCategory(post);
              return (
                <PostListItem
                  key={post.id}
                  archiveImage={index === 0 ? 'lead' : 'regular'}
                  post={post}
                  href={buildPostHref(post, postCategory)}
                  categorySlug={postCategory?.slug}
                  categoryName={postCategory?.name}
                  hideImage={category.slug === 'otobus-duraklari'}
                />
              );
            })}
          </div>

          <CategoryPagination path={`/${category.slug}`} page={page} totalPages={totalPages} />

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
