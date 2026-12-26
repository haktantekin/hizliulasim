import { isAgentPage } from '@/lib/agentPaths';
import { buildGuideNavigation } from '@/lib/guideQuickLinks';
import ArticleIntro from '@/components/blog/ArticleIntro';
import {
  fetchInternalLinkCandidates,
  fetchWalkingRouteCategories,
} from '@/services/wordpress';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import MainCategoryClient from '../MainCategoryClient';
import { resolveArchiveFilters } from '@/lib/archiveFilters';
import SubCategoryClient from './SubCategoryClient';
import Breadcrumb from '@/components/ui/Breadcrumb';
import PostLocationMap from '@/components/blog/PostLocationMap';
import { Fragment } from 'react';
import PostComments from '@/components/blog/PostComments';
import InjectBusWidgetAfterTable from '@/components/blog/InjectBusWidgetAfterTable';
import { buildArticleContent } from '@/lib/articleToc';
import StructuredData from '@/components/seo/StructuredData';
import { buildArticleEntitySchema } from '@/lib/entitySchema';
import { isLegacyContentPath } from '@/lib/legacyContentPaths';
import { articleAuthor, articleTitle } from '@/lib/articlePublication';
import { resolveRootPostRoute } from '@/lib/postRoute';
import { rankInternalLinks } from '@/lib/internalLinking';
import SemanticInternalLinks from '@/components/blog/SemanticInternalLinks';
import { articleLineCodes } from "@/services/bus-directory";
import { extractAnswerSummary } from '@/lib/answerSummary';
import { loadArchiveCategories, loadArchiveTags, loadCategoryPosts } from '@/components/blog/loadCategoryPosts';
import { loadArticle, lookupChildCategory } from '@/components/blog/loadArticle';
import { archiveCopy, CATEGORY_POSTS_PER_PAGE, categoryPagePath, parseCategoryPage } from './categoryPagination';
import { walkingRoutesSlug } from '@/lib/walkingRoutes';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';

type PageProps = {
  params: Promise<{ mainCategory: string; category: string }>;
  searchParams: Promise<{ page?: string | string[]; il?: string | string[] }>;
};

/* ─────────────────────── Metadata ─────────────────────── */

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { mainCategory, category: categorySlug } = await params;
  if (isLegacyContentPath(`/${mainCategory}`)) notFound();

  // Resolve the taxonomy first so category pages do not probe posts by slug.
  const allCategories = await loadArchiveCategories();
  const walking = mainCategory === walkingRoutesSlug ? await fetchWalkingRouteCategories(allCategories, categorySlug) : null;
  if (mainCategory === walkingRoutesSlug && !walking) notFound();
  const mainCat = walking?.parent ?? allCategories.find((category) => category.slug === mainCategory);
  const cat = walking?.category
    ?? allCategories.find((category) => category.slug === categorySlug && category.parentId === mainCat?.id)
    ?? await lookupChildCategory(mainCategory, categorySlug);

  // 1) Sub-category page metadata
  if (cat) {
    if (!mainCat || cat.parentId !== mainCat.id) {
      notFound();
    }

    const page = parseCategoryPage((await searchParams).page);
    if (page === null) notFound();
    const il = (await searchParams).il;
    const filters = mainCategory === 'ulasim-rehberi' && il
      ? resolveArchiveFilters(mainCat, allCategories, await loadArchiveTags(), { il, kategori: cat.slug })
      : null;
    const { posts } = await loadCategoryPosts(cat.id, page, filters?.tagId);
    const canonical = `${SITE_URL}${categoryPagePath(`/${mainCategory}/${cat.slug}`, filters?.tagId ? 1 : page)}`;
    const { title, description } = archiveCopy(cat, page, posts);
    return {
      title,
      description,
      alternates: { canonical },
      ...((filters?.tagId || (walking && posts.length === 0)) && { robots: { index: false, follow: true } }),
      openGraph: {
        title: `${title} | Hızlı Ulaşım`,
        description,
        url: canonical,
        type: 'website',
        siteName: 'Hızlı Ulaşım',
        locale: 'tr_TR',
      },
      twitter: {
        card: 'summary',
        title: `${title} | Hızlı Ulaşım`,
        description,
      },
    };
  }

  // 2) Post detail fallback metadata
  const post = await loadArticle(categorySlug);
  if (post) {
    const route = resolveRootPostRoute({
      mainCategorySlug: mainCategory,
      postSlug: post.slug,
      postCategoryIds: post.categoryIds,
      categories: allCategories,
    });
    if (!route) notFound();

    const title = articleTitle(post.title);
    const author = articleAuthor(post.author);
    const description = post.seoDescription;
    const canonical = `${SITE_URL}${route.pathname}`;
    const images = post.featuredImage
      ? [
          {
            url: post.featuredImage.url,
            width: post.featuredImage.width,
            height: post.featuredImage.height,
            alt: post.featuredImage.alt,
          },
        ]
      : undefined;

    return {
      title,
      description,
      alternates: { canonical },
      robots: { index: true, follow: true },
      openGraph: {
        type: 'article',
        title,
        description,
        url: canonical,
        siteName: 'Hızlı Ulaşım',
        locale: 'tr_TR',
        publishedTime: post.publishedAt,
        modifiedTime: post.modifiedAt,
        authors: author ? [author.name] : undefined,
        images,
      },
      twitter: {
        card: post.featuredImage ? 'summary_large_image' : 'summary',
        title,
        description,
        images: post.featuredImage ? [post.featuredImage.url] : undefined,
      },
      authors: author ? [author] : undefined,
    };
  }

  // 3) Neither found
  return {
    title: 'Bulunamadı',
    robots: { index: false, follow: false },
  };
}

/* ─────────────────────── Page Component ─────────────────────── */

export default async function SubCategoryPage({ params, searchParams }: PageProps) {
  const { mainCategory: mainCategorySlug, category: categorySlug } = await params;
  if (isLegacyContentPath(`/${mainCategorySlug}`)) notFound();

  // Resolve the taxonomy first so category pages do not probe posts by slug.
  const allCategories = await loadArchiveCategories();
  const walking = mainCategorySlug === walkingRoutesSlug ? await fetchWalkingRouteCategories(allCategories, categorySlug) : null;
  if (mainCategorySlug === walkingRoutesSlug && !walking) notFound();
  const mainCategory = walking?.parent ?? allCategories.find((c) => c.slug === mainCategorySlug) ?? null;
  const category = walking?.category
    ?? allCategories.find((item) => item.slug === categorySlug && item.parentId === mainCategory?.id)
    ?? await lookupChildCategory(mainCategorySlug, categorySlug);

  if (category && (!mainCategory || category.parentId !== mainCategory.id)) {
    notFound();
  }

  /* ────── CASE 1: Sub-category listing ────── */
  if (category) {
    const page = parseCategoryPage((await searchParams).page);
    if (page === null) notFound();
    const filters = mainCategory?.slug === 'ulasim-rehberi'
      ? resolveArchiveFilters(mainCategory, allCategories, await loadArchiveTags(), {
          il: (await searchParams).il, kategori: category.slug,
        })
      : null;
    const { posts: initialPosts, totalPages, total } = await loadCategoryPosts(category.id, page, filters?.tagId);
    const { title, description } = archiveCopy(category, page, initialPosts);
    const categoryPath = `/${mainCategorySlug}/${category.slug}`;
    const archiveUrl = `${SITE_URL}${categoryPagePath(categoryPath, filters?.tagId ? 1 : page)}`;

    const parentCategory = category.parentId
      ? allCategories.find((c) => c.id === category.parentId)
      : null;
    const mainCatForSchema = parentCategory || mainCategory;

    return (
      <>
        {/* JSON-LD: CollectionPage */}
        <StructuredData
          id={`schema-collection-${category.slug}`}
          data={{
              '@context': 'https://schema.org',
              '@type': 'CollectionPage',
              name: title,
              description,
              url: archiveUrl,
              isPartOf: {
                '@type': 'WebSite',
                name: 'Hızlı Ulaşım',
                url: SITE_URL,
              },
              ...(initialPosts.length > 0 && {
                mainEntity: {
                  '@type': 'ItemList',
                  numberOfItems: initialPosts.length,
                  itemListElement: initialPosts.map((p, i) => ({
                    '@type': 'ListItem',
                    position: i + 1,
                    url: `${SITE_URL}/${mainCategorySlug}/${category.slug}/${p.slug}`,
                    name: p.title,
                  })),
                },
              }),
          }}
        />
        {/* JSON-LD: BreadcrumbList */}
        <StructuredData
          id={`schema-breadcrumb-${category.slug}`}
          data={{
              '@context': 'https://schema.org',
              '@type': 'BreadcrumbList',
              itemListElement: [
                {
                  '@type': 'ListItem',
                  position: 1,
                  name: 'Ana Sayfa',
                  item: SITE_URL,
                },
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: 'Kategoriler',
                  item: `${SITE_URL}/kategoriler`,
                },
                ...(mainCatForSchema
                  ? [
                      {
                        '@type': 'ListItem',
                        position: 3,
                        name: mainCatForSchema.name,
                        item: `${SITE_URL}/${mainCatForSchema.slug}`,
                      },
                    ]
                  : []),
                {
                  '@type': 'ListItem',
                  position: mainCatForSchema ? 4 : 3,
                  name: title,
                  item: archiveUrl,
                },
              ],
          }}
        />
        {filters && mainCategory ? (
          <MainCategoryClient
            key={`${category.id}-${page}`}
            category={mainCategory}
            selectedChild={category}
            allCategories={allCategories}
            subCategories={[]}
            filters={filters}
            total={total}
            initialPosts={initialPosts}
            page={page}
            totalPages={totalPages ?? Math.ceil((total ?? category.postCount) / CATEGORY_POSTS_PER_PAGE)}
          />
        ) : (
          <SubCategoryClient
            key={`${category.id}-${page}`}
            category={category}
            mainCategory={mainCategory ?? category}
            initialPosts={initialPosts}
            categoryPath={categoryPath}
            page={page}
            totalPages={totalPages ?? Math.ceil(category.postCount / CATEGORY_POSTS_PER_PAGE)}
          />
        )}
      </>
    );
  }

  /* ────── CASE 2: Post detail (slug matched a post, not a category) ────── */
  const post = await loadArticle(categorySlug);
  if (post) {
    const route = resolveRootPostRoute({
      mainCategorySlug,
      postSlug: post.slug,
      postCategoryIds: post.categoryIds,
      categories: allCategories,
    });
    if (!route) notFound();

    const postCategory = route.category;
    const postMainCategory = route.category;
    const postCanonicalUrl = `${SITE_URL}${route.pathname}`;

    const [internalLinkCandidates, activeLines] = await Promise.all([
      fetchInternalLinkCandidates({ categoryIds: [postMainCategory.id] }),
      articleLineCodes(post.content),
    ]);
    const internalLinks = rankInternalLinks({
      currentPost: post,
      candidates: internalLinkCandidates,
      categories: allCategories,
      preferredRootCategoryId: postMainCategory.id,
    });

    const { summaryHtml, contentHtml } = extractAnswerSummary(post.content, post.excerpt, activeLines);
    const { html, headings } = buildArticleContent(contentHtml, post.title);
    const { html: renderedContent, links } = postMainCategory.slug === 'ulasim-rehberi'
      ? buildGuideNavigation(post.slug, headings, html) : { html, links: [] };

    return (
      <div className="container mx-auto px-4 pt-3 pb-6 md:py-6">
        <Breadcrumb
          className="mb-3 md:mb-6 max-md:[&>span:last-child]:hidden max-md:[&>span:nth-last-child(2)]:hidden"
          items={[
            { label: 'Kategoriler', href: '/kategoriler' },
            ...(postMainCategory
              ? [{ label: postMainCategory.name, href: `/${postMainCategory.slug}` }]
              : []),
            ...(postCategory && postMainCategory && postCategory.parentId
              ? [
                  {
                    label: postCategory.name,
                    href: `/${postMainCategory.slug}/${postCategory.slug}`,
                  },
                ]
              : []),
            { label: post.title },
          ]}
        />

        {isAgentPage(new URL(postCanonicalUrl).pathname) && <link rel="alternate" type="text/markdown" href={postCanonicalUrl + '.md'} />}
        <ArticleIntro post={post} category={postMainCategory.slug} summary={summaryHtml} content={renderedContent} headings={headings} links={links} />

        <article className="post-detail space-y-6">
          {post.location && renderedContent.includes('[map]') ? (
            renderedContent.split('[map]').map((part, idx, arr) => (
              <Fragment key={`content-part-${idx}`}>
                {part && <div dangerouslySetInnerHTML={{ __html: part }} />}
                {idx < arr.length - 1 && post.location && (
                  <PostLocationMap
                    latitude={post.location.latitude}
                    longitude={post.location.longitude}
                    title={post.title}
                  />
                )}
              </Fragment>
            ))
          ) : (
            <div dangerouslySetInnerHTML={{ __html: renderedContent }} />
          )}
        </article>

        <InjectBusWidgetAfterTable />

        {!renderedContent.includes('[map]') && post.location && (
          <PostLocationMap
            latitude={post.location.latitude}
            longitude={post.location.longitude}
            title={post.title}
          />
        )}

        <StructuredData
          id={`schema-article-${post.slug}`}
          data={buildArticleEntitySchema({
            post,
            category: postCategory || mainCategory,
            mainCategory: postMainCategory,
            canonicalUrl: postCanonicalUrl,
            siteUrl: SITE_URL,
          })}
        />

        {/* Yorumlar */}
        <PostComments postId={post.id} />

        <SemanticInternalLinks links={internalLinks} categories={allCategories} />
      </div>
    );
  }

  /* ────── Neither category nor post found ────── */
  notFound();
}
