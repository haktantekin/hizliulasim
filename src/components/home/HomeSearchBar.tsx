'use client';

import { useRef, useState } from 'react';
import { Bus, Search, X } from 'lucide-react';

import { BUS_SEARCH_CATEGORY_SLUG } from '@/lib/searchPage';

export default function HomeSearchBar({ busOnly = false }: { busOnly?: boolean }) {
  const [searchTerm, setSearchTerm] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const inputLabel = busOnly ? 'Otobüs hattı ara' : 'Sitede ara';
  const Icon = busOnly ? Bus : Search;

  return (
    <form data-tip={busOnly ? undefined : 'search'} action="/arama" method="get" role="search" aria-label={busOnly ? 'Otobüs hattı araması' : 'Site araması'} className="relative w-full">
      {busOnly && <input type="hidden" name="kategori" value={BUS_SEARCH_CATEGORY_SLUG} />}
      <input
        ref={input}
        type="search"
        name="q"
        aria-label={inputLabel}
        value={searchTerm}
        onChange={(event) => setSearchTerm(event.target.value)}
        placeholder={busOnly ? 'Otobüs hattı ara (ör: 500T)' : 'Rehber, yer veya tren saati ara'}
        className={`min-h-11 w-full rounded-full border border-brand-light-blue bg-white py-2.5 pl-4 text-base md:text-sm text-gray-700 placeholder-gray-500 focus:border-brand-orange focus:outline-none ${!busOnly && searchTerm ? 'pr-20' : 'pr-12'} ${busOnly ? '' : '[&::-webkit-search-cancel-button]:hidden'}`}
        minLength={2}
        maxLength={100}
        required
      />
      {!busOnly && searchTerm && (
        <button
          type="button"
          aria-label="Aramayı temizle"
          onClick={() => { setSearchTerm(''); input.current?.focus(); }}
          className="absolute inset-y-1 right-11 grid w-8 place-items-center rounded-full text-gray-500 hover:text-gray-700 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
      <button
        type="submit"
        aria-label={inputLabel}
        className="absolute inset-y-1 right-1 grid w-9 place-items-center rounded-full bg-brand-orange text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
      >
        <Icon size={18} aria-hidden="true" />
      </button>
    </form>
  );
}
