import Link from 'next/link';
import { categoryPagePath } from '@/app/[mainCategory]/[category]/categoryPagination';

type Props = { path: string; page: number; totalPages: number };

export default function CategoryPagination({ path, page, totalPages }: Props) {
  if (totalPages < 2) return null;
  // Keep all current archive pages one click away. Bound unusually large counts.
  const pages = totalPages <= 24
    ? Array.from({ length: totalPages }, (_, index) => index + 1)
    : [...new Set([1, page - 1, page, page + 1, totalPages])]
        .filter(n => n >= 1 && n <= totalPages);
  return (
    <nav aria-label="Kategori sayfaları" className="mt-6 flex flex-wrap justify-center gap-2">
      {pages.map(n => n === page ? (
        <span key={n} aria-current="page" className="rounded bg-brand-soft-blue px-4 py-2 text-white">{n}</span>
      ) : (
        <Link
          key={n}
          prefetch={false}
          href={categoryPagePath(path, n)}
          aria-label={`Sayfa ${n}`}
          rel={n === page - 1 ? 'prev' : n === page + 1 ? 'next' : undefined}
          className="rounded border border-brand-soft-blue px-4 py-2 text-brand-soft-blue hover:underline"
        >
          {n}
        </Link>
      ))}
    </nav>
  );
}
