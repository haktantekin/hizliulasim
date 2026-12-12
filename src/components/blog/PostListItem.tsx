"use client";

import Link from "next/link";
import Image from "next/image";
import type { BlogPost } from "@/types/WordPress";
import { getDummyImageForCategory } from "@/lib/getDummyImage";
import { formatTrDateTime } from "@/lib/dateTime";

// Categories that typically have accessibility-related info
const ACCESSIBLE_CATEGORY_SLUGS = [
  'otobus-hatlari',
  'rayli-sistemler',
  'metro-hatlari',
  'tramvay-hatlari',
  'ulasim-rehberi',
];

// Archive grid: container px-4, gap-6, two columns at md and three at lg.
const archiveSizes = [
  '(min-width: 96rem) calc(91rem / 3)',
  '(min-width: 80rem) 25rem',
  '(min-width: 64rem) calc(59rem / 3)',
  '(min-width: 48rem) 22.25rem',
  '(min-width: 40rem) 38rem',
  'calc(100vw - 2rem)',
].join(', ');

interface Props {
  archiveImage?: 'lead' | 'regular';
  post: BlogPost;
  href: string;
  className?: string;
  categorySlug?: string;
  categoryName?: string;
  hideImage?: boolean;
  showAccessibility?: boolean;
}

export default function PostListItem({ post, href, className = "", categorySlug, categoryName, hideImage, showAccessibility, archiveImage }: Props) {
  const hasAccessibilityBadge = showAccessibility || (categorySlug && ACCESSIBLE_CATEGORY_SLUGS.includes(categorySlug));
  const image = post.featuredImage ?? (categorySlug && getDummyImageForCategory(categorySlug, post.title));
  const lead = archiveImage === 'lead';
  return (
    <Link
      href={href}
      className={`flex flex-col gap-3 relative border-b border-brand-light-blue pb-5 last:border-0 ${className}`}
    >
      {!hideImage && (
        <div
          style={{ position: 'relative', width: '100%', paddingBottom: '56.25%' }}
          className="bg-gray-100 rounded-md overflow-hidden"
        >
          {image ? (
            <Image
              src={image.url}
              alt={image.alt}
              fill
              className="object-cover"
              loading={lead ? 'eager' : undefined}
              fetchPriority={lead ? 'high' : undefined}
              sizes={archiveImage ? archiveSizes : '(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw'}
            />
          ) : (
            <div className={`${archiveImage ? 'absolute inset-0' : 'h-full w-full'} flex items-center justify-center text-gray-400 text-sm`}>
              Görsel yok
            </div>
          )}
        </div>
      )}
      <div className="flex flex-col mr-auto">
        {categoryName && <div className="text-xs text-brand-orange font-medium">{categoryName}</div>}
        <h3 className="font-medium line-clamp-2 my-1 text-base leading-[20px]">{post.title}</h3>
        {post.excerpt && (
          <p className="text-xs font-light text-gray-400 line-clamp-3">{post.excerpt}</p>
        )}
        <div className="text-xs text-gray-400 font-light mt-1">
          {formatTrDateTime(post.publishedAt)}
        </div>
        {hasAccessibilityBadge && (
          <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 text-[10px] bg-green-50 text-green-700 rounded-full border border-green-200 w-fit">
            ♿ Erişilebilirlik bilgisi
          </span>
        )}
      </div>
     
    </Link>
  );
}
