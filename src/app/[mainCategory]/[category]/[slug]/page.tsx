import { isAgentPage } from '@/lib/agentPaths';
import { buildGuideNavigation } from '@/lib/guideQuickLinks';
import ArticleIntro from '@/components/blog/ArticleIntro';
import {
  fetchCategoryBySlug,
  fetchInternalLinkCandidates,
  fetchWalkingRouteCategories,
} from "@/services/wordpress";
import type { Metadata } from "next";
import { loadArchiveCategories } from '@/components/blog/loadCategoryPosts';
import { loadArticle } from '@/components/blog/loadArticle';
import Breadcrumb from "@/components/ui/Breadcrumb";
import { Fragment } from "react";
import PostLocationMap from "@/components/blog/PostLocationMap";
import FaqAccordion from "@/components/ui/FaqAccordion";
import PostComments from "@/components/blog/PostComments";
import InjectBusWidgetAfterTable from "@/components/blog/InjectBusWidgetAfterTable";
import { buildArticleContent } from "@/lib/articleToc";
import { notFound } from "next/navigation";
import StructuredData from "@/components/seo/StructuredData";
import { buildArticleEntitySchema } from "@/lib/entitySchema";
import { isLegacyContentPath } from "@/lib/legacyContentPaths";
import { articleAuthor, articleTitle } from '@/lib/articlePublication';
import { rankInternalLinks } from "@/lib/internalLinking";
import SemanticInternalLinks from "@/components/blog/SemanticInternalLinks";
import { articleLineCodes } from "@/services/bus-directory";
import { extractAnswerSummary } from "@/lib/answerSummary";
import { walkingRoutesSlug } from '@/lib/walkingRoutes';

async function loadArticleCategories(mainCategory: string, category: string) {
  const categories = await loadArchiveCategories();
  if (mainCategory === walkingRoutesSlug) {
    const walking = await fetchWalkingRouteCategories(categories, category);
    if (!walking) notFound();
    return { categories, mainCat: walking.parent, cat: walking.category };
  }

  const mainCat = categories.find((item) => item.slug === mainCategory && !item.parentId)
    ?? await fetchCategoryBySlug(mainCategory);
  if (!mainCat) notFound();
  const cat = categories.find((item) => item.slug === category && item.parentId === mainCat.id)
    ?? await fetchCategoryBySlug(category);
  if (!cat || cat.parentId !== mainCat.id) notFound();
  return { categories, mainCat, cat };
}

export default async function BlogPostPage({ params }: { params: Promise<{ mainCategory: string; category: string; slug: string }> }) {
  const { slug, category, mainCategory } = await params;
  if (isLegacyContentPath(`/${mainCategory}`)) notFound();

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
  const canonicalUrl = `${baseUrl}/${mainCategory}/${category}/${slug}`;
  const { categories, mainCat, cat } = await loadArticleCategories(mainCategory, category);
  const resolvedCategories = Array.from(
    new Map([...categories, mainCat, cat].map((item) => [item.id, item])).values(),
  );

  const post = await loadArticle(slug);
  if (!post || !post.categoryIds.includes(cat.id)) {
    notFound();
  }
  
  const [internalLinkCandidates, activeLines] = await Promise.all([
    fetchInternalLinkCandidates({ categoryIds: [cat.id, mainCat.id] }),
    articleLineCodes(post.content),
  ]);
  const internalLinks = rankInternalLinks({
    currentPost: post,
    candidates: internalLinkCandidates,
    categories: resolvedCategories,
    preferredRootCategoryId: mainCat.id,
  });

  const { summaryHtml, contentHtml } = extractAnswerSummary(post.content, post.excerpt, activeLines);
  const { html, headings } = buildArticleContent(contentHtml, post.title);
  const { html: renderedContent, links } = mainCat.slug === 'ulasim-rehberi'
    ? buildGuideNavigation(post.slug, headings, html) : { html, links: [] };

  return (
    <div className="container mx-auto px-4 pt-3 pb-6 md:py-6">
      <Breadcrumb
        className="mb-3 md:mb-6 max-md:[&>span:last-child]:hidden max-md:[&>span:nth-last-child(2)]:hidden"
        items={[
          { label: 'Kategoriler', href: '/kategoriler' },
          ...(mainCat ? [{ label: mainCat.name, href: `/${mainCat.slug}` }] : []),
          ...(cat ? [{ label: cat.name, href: `/${mainCategory}/${cat.slug}` }] : []),
          { label: post.title },
        ]}
      />

      {isAgentPage(new URL(canonicalUrl).pathname) && <link rel="alternate" type="text/markdown" href={canonicalUrl + '.md'} />}
      <ArticleIntro post={post} category={mainCat.slug} summary={summaryHtml} content={renderedContent} headings={headings} links={links} />

      {/* İçerikte [map] shortcode'u varsa, haritayı oraya göm */}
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

      {/* Shortcode kullanılmadıysa fallback olarak haritayı göster */}
      {!renderedContent.includes('[map]') && post.location && (
        <PostLocationMap
          latitude={post.location.latitude}
          longitude={post.location.longitude}
          title={post.title}
        />
      )}

      {/* FAQ Accordion */}
      {post.faq && post.faq.length > 0 && (
        <FaqAccordion items={post.faq} />
      )}

      <StructuredData
        id={`schema-article-${post.slug}`}
        data={buildArticleEntitySchema({
          post,
          category: cat,
          mainCategory: mainCat,
          canonicalUrl,
          siteUrl: baseUrl,
        })}
      />
      {/* FAQ Schema */}
      {post.faq && post.faq.length > 0 && (
        <StructuredData
          id={`schema-faq-${post.slug}`}
          data={{
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: post.faq.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: {
                '@type': 'Answer',
                text: item.answer,
              },
            })),
          }}
        />
      )}
      {/* Yorumlar */}
      <PostComments postId={post.id} />

      <SemanticInternalLinks links={internalLinks} categories={resolvedCategories} />
    </div>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ mainCategory: string; category: string; slug: string }> }): Promise<Metadata> {
  const { slug, category, mainCategory } = await params;
  if (isLegacyContentPath(`/${mainCategory}`)) notFound();

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
  const { cat } = await loadArticleCategories(mainCategory, category);

  const post = await loadArticle(slug);
  if (!post || !post.categoryIds.includes(cat.id)) {
    notFound();
  }

  const title = articleTitle(post.title);
  const author = articleAuthor(post.author);
  const description = post.seoDescription;
  const canonical = `${baseUrl}/${mainCategory}/${category}/${post.slug}`;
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
    alternates: {
      canonical,
    },
    robots: {
      index: true,
      follow: true,
      nocache: false,
      googleBot: {
        index: true,
        follow: true,
      },
    },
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
