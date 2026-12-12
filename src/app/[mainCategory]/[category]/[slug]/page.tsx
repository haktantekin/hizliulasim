import Image from "next/image";
import {
  fetchPostBySlug,
  fetchCategories,
  fetchCategoryBySlug,
  fetchInternalLinkCandidates,
} from "@/services/wordpress";
import type { Metadata } from "next";
import Breadcrumb from "@/components/ui/Breadcrumb";
import { Fragment } from "react";
import PostLocationMap from "@/components/blog/PostLocationMap";
import FaqAccordion from "@/components/ui/FaqAccordion";
import { getDummyImageForCategory } from "@/lib/getDummyImage";
import PostComments from "@/components/blog/PostComments";
import InjectBusWidgetAfterTable from "@/components/blog/InjectBusWidgetAfterTable";
import PostTransitWidget from "@/components/blog/PostTransitWidget";
import ArticleToc from "@/components/blog/ArticleToc";
import { buildArticleContent } from "@/lib/articleToc";
import { notFound } from "next/navigation";
import StructuredData from "@/components/seo/StructuredData";
import { buildArticleEntitySchema } from "@/lib/entitySchema";
import { isLegacyContentPath } from "@/lib/legacyContentPaths";
import ArticleByline from '@/components/blog/ArticleByline';
import { articleAuthor, articleTitle } from '@/lib/articlePublication';
import { rankInternalLinks } from "@/lib/internalLinking";
import SemanticInternalLinks from "@/components/blog/SemanticInternalLinks";
import AnswerSummary from "@/components/blog/AnswerSummary";
import { articleLineCodes } from "@/services/bus-directory";
import { extractAnswerSummary } from "@/lib/answerSummary";
import { coordinatesInRouteSearchArea } from "@/lib/transit/route-search-area";

export default async function BlogPostPage({ params }: { params: Promise<{ mainCategory: string; category: string; slug: string }> }) {
  const { slug, category, mainCategory } = await params;
  if (isLegacyContentPath(`/${mainCategory}`)) notFound();

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
  const canonicalUrl = `${baseUrl}/${mainCategory}/${category}/${slug}`;
  const categories = await fetchCategories();
  const mainCat = categories.find((item) => item.slug === mainCategory)
    ?? await fetchCategoryBySlug(mainCategory);
  if (!mainCat) {
    notFound();
  }

  const cat = categories.find((item) => item.slug === category)
    ?? await fetchCategoryBySlug(category);

  if (!cat || cat.parentId !== mainCat.id) {
    notFound();
  }
  const resolvedCategories = Array.from(
    new Map([...categories, mainCat, cat].map((item) => [item.id, item])).values(),
  );

  const post = await fetchPostBySlug(slug);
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
  const { html: renderedContent, headings } = buildArticleContent(contentHtml, post.title);

  return (
    <div className="container mx-auto px-4 py-6">
      <Breadcrumb
        className="mb-6"
        items={[
          { label: 'Kategoriler', href: '/kategoriler' },
          ...(mainCat ? [{ label: mainCat.name, href: `/${mainCat.slug}` }] : []),
          ...(cat ? [{ label: cat.name, href: `/${mainCategory}/${cat.slug}` }] : []),
          { label: post.title },
        ]}
      />

      {post.featuredImage ? (
        <div className="relative w-full h-64 md:h-96 mb-6">
          <Image src={post.featuredImage.url} alt={post.featuredImage.alt} fill className="object-cover rounded-lg" priority sizes="100vw" />
        </div>
      ) : (() => {
        const dummyImage = getDummyImageForCategory(mainCat?.slug, post.title);
        return dummyImage ? (
          <div className="relative w-full h-64 md:h-96 mb-6">
            <Image src={dummyImage.url} alt={dummyImage.alt} fill className="object-cover rounded-lg" priority sizes="100vw" />
          </div>
        ) : null;
      })()}

      <h1 className="text-2xl font-bold mb-4 text-brand-soft-blue">{post.title}</h1>

      <ArticleByline post={post} />

      <AnswerSummary html={summaryHtml} />

      {post.location && coordinatesInRouteSearchArea(post.location.latitude, post.location.longitude) && (
        <PostTransitWidget postTitle={post.title} destination={post.location} />
      )}

      <ArticleToc headings={headings} />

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

  const categories = await fetchCategories();
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';

  const mainCat = categories.find((item) => item.slug === mainCategory)
    ?? await fetchCategoryBySlug(mainCategory);
  if (!mainCat) {
    notFound();
  }

  const cat = categories.find((item) => item.slug === category)
    ?? await fetchCategoryBySlug(category);
  if (!cat || cat.parentId !== mainCat.id) {
    notFound();
  }

  const post = await fetchPostBySlug(slug);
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
