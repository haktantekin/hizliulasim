import Image from 'next/image';
import { getDummyImageForCategory } from '@/lib/getDummyImage';
import type { BlogPost } from '@/types/WordPress';

// Tailwind container widths minus the article's px-4 padding on both sides.
const coverSizes = [
  '(min-width: 96rem) 94rem',
  '(min-width: 80rem) 78rem',
  '(min-width: 64rem) 62rem',
  '(min-width: 48rem) 46rem',
  '(min-width: 40rem) 38rem',
  'calc(100vw - 2rem)',
].join(', ');

interface Props {
  post: Pick<BlogPost, 'featuredImage' | 'title'>;
  categorySlug?: string;
}

export default function ArticleCover({ post, categorySlug }: Props) {
  const image = post.featuredImage ?? (categorySlug && getDummyImageForCategory(categorySlug, post.title));
  if (!image) return null;

  return (
    <div className="relative w-full aspect-[2/1] md:aspect-auto md:h-96 mb-4 md:mb-6">
      <Image
        src={image.url}
        alt={image.alt}
        fill
        loading="lazy"
        sizes={coverSizes}
        className="object-cover rounded-lg"
      />
    </div>
  );
}
