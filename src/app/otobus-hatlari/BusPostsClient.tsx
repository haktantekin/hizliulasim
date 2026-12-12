'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Heart } from 'lucide-react';
import { useAppSelector } from '@/store/hooks';
import { useUpdateFavorite } from '@/hooks/useAuth';
import AuthModal from '@/components/ui/AuthModal';
import { buildIettLineContextHref } from '@/lib/iett-route-variant-codes';
import { slugify } from '@/lib/slugify';

type Line = { code: string; name: string };

export default function BusPostsClient({ lines }: { lines: Line[] }) {
  const [query, setQuery] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const { isAuthenticated, favorites } = useAppSelector((state) => state.user);
  const updateFavorite = useUpdateFavorite();
  const saved = new Set(favorites.routes.map((route) => route.id));
  const terms = slugify(query).split('-').filter(Boolean);
  const matches = terms.length ? lines.filter(({ code, name }) => {
    const label = slugify(code + ' ' + name);
    return terms.every((term) => label.includes(term));
  }) : lines;

  return (
    <>
      <label htmlFor="istanbul-bus-search" className="sr-only">İstanbul otobüs hatlarında ara</label>
      <input
        id="istanbul-bus-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Hat numarası veya güzergâh ara"
        className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-gray-900 focus:border-brand-soft-blue focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/20 sm:max-w-lg"
      />
      <p role="status" className="my-3 text-sm text-gray-600">
        {matches.length ? matches.length + ' hat' : 'Aramanızla eşleşen otobüs hattı bulunamadı.'}
      </p>
      <ul className="grid gap-2 md:grid-cols-2">
        {matches.map(({ code, name }) => {
          const isFav = isAuthenticated && saved.has(code);
          return (
            <li key={code} className="flex items-center gap-1 rounded-xl border border-gray-200 bg-white pl-1 hover:border-brand-soft-blue">
              <button
                type="button"
                onClick={() => {
                  if (!isAuthenticated) { setAuthModalOpen(true); return; }
                  updateFavorite.mutate({
                    type: 'routes',
                    action: isFav ? 'remove' : 'add',
                    item: { id: code, name: code + ' · ' + name },
                  });
                }}
                className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-orange-50"
                aria-label={code + (isFav ? ' hattını favorilerden çıkar' : ' hattını favorilere ekle')}
                aria-pressed={isFav}
              >
                <Heart size={16} aria-hidden="true" className={isFav ? 'text-brand-orange fill-brand-orange' : 'text-gray-400'} />
              </button>
              <Link
                href={buildIettLineContextHref(code)}
                prefetch={false}
                className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-3 text-sm text-gray-900 hover:text-brand-soft-blue"
              >
                <span className="shrink-0 rounded-lg bg-brand-soft-blue/10 px-2 py-1 font-bold text-brand-dark-blue">{code}</span>
                <span className="min-w-0 flex-1 break-words">{name}</span>
                <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-gray-400" />
              </Link>
            </li>
          );
        })}
      </ul>
      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </>
  );
}
