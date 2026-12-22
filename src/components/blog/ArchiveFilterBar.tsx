'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import { archiveFilterPath, type ArchiveFilters } from '@/lib/archiveFilters';

type Props = {
  slug: string;
  filters: ArchiveFilters;
  total: number | null;
};

export default function ArchiveFilterBar({ slug, filters, total }: Props) {
  const drawer = useRef<HTMLDialogElement>(null);
  const { selection, cities, abroad, categories } = filters;
  const [city, setCity] = useState(selection.il);
  const [open, setOpen] = useState(false);
  const guide = slug === 'ulasim-rehberi';
  const location = [...cities, ...abroad].find(item => item.slug === selection.il);
  const category = categories.find(item => item.slug === selection.kategori);
  const count = Number(Boolean(location)) + Number(Boolean(category));
  const close = () => drawer.current?.close();

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('popstate', close);
      document.body.style.overflow = previous;
    };
  }, [open]);

  function show() {
    setCity(selection.il);
    drawer.current?.showModal();
    setOpen(true);
  }

  return (
    <section aria-label="Yazı filtreleri" className="mb-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls="archive-drawer"
          onClick={show}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-soft-blue px-4 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:ring-brand-orange">
          <SlidersHorizontal size={16} aria-hidden /> Filtrele
          {count > 0 && <span className="rounded-full bg-white px-1.5 text-xs text-brand-dark-blue">{count}</span>}
        </button>
        {[location, category].map(term => term && (
          <Link key={term.slug} prefetch={false} scroll={false}
            href={archiveFilterPath(slug, { ...selection, [term === location ? 'il' : 'kategori']: '' })}
            aria-label={term.name + ' filtresini kaldır'}
            className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full bg-slate-100 px-3 text-sm font-medium text-brand-dark-blue hover:bg-slate-200 focus-visible:ring-2">
            {term.name}<X size={15} aria-hidden className="shrink-0" />
          </Link>
        ))}
        {count > 1 && (
          <Link prefetch={false} scroll={false} href={'/' + slug} className="py-2 text-sm text-brand-dark-blue underline">
            Filtreleri temizle
          </Link>
        )}
        <span role="status" className="ml-auto text-sm text-gray-600">{total !== null && `${total} yazı`}</span>
      </div>
      {/* Keep the navigation in the server-rendered document even when the panel is closed. */}
      <dialog id="archive-drawer" ref={drawer} aria-labelledby="archive-drawer-title"
        onClose={() => setOpen(false)}
        onClick={event => { if (event.target === event.currentTarget) close(); }}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-96 max-w-[94vw] overflow-hidden border-0 bg-white p-0 text-gray-900 shadow-xl backdrop:bg-black/50">
        <div className="flex h-full flex-col [&_:focus-visible]:ring-2 [&_:focus-visible]:ring-inset [&_:focus-visible]:ring-brand-soft-blue">
          <header className="flex items-center justify-between border-b border-slate-200 py-2 pr-2 pl-5">
            <h2 id="archive-drawer-title" className="text-lg font-bold text-brand-dark-blue">Filtreler</h2>
            <button type="button" onClick={close} aria-label="Filtreleri kapat" className="grid size-11 place-items-center rounded-full hover:bg-slate-100">
              <X size={20} aria-hidden />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
            {guide && (
              <label className="mb-5 grid gap-2 text-sm font-semibold text-brand-dark-blue">
                İl
                <select aria-label="İl" value={city} onChange={event => setCity(event.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal text-gray-900">
                  <option value="">Tüm iller</option>
                  {cities.map(item => <option key={item.id} value={item.slug}>{item.name}</option>)}
                  {abroad.length > 0 && <optgroup label="Yurt dışı">
                    {abroad.map(item => <option key={item.id} value={item.slug}>{item.name}</option>)}
                  </optgroup>}
                </select>
              </label>
            )}
            <h3 className="mb-2 text-sm font-semibold text-brand-dark-blue">Kategori</h3>
            <nav aria-label="Kategori filtreleri" className="space-y-1">
              {[{ id: 0, name: guide ? 'Tüm kategoriler' : 'Tümü', slug: '' }, ...categories].map(item => {
                const selected = item.slug === selection.kategori;
                return (
                  <Link key={item.id} prefetch={false} scroll={false} onNavigate={close}
                    href={archiveFilterPath(slug, { il: city, kategori: item.slug })}
                    aria-current={selected ? 'true' : undefined}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm hover:bg-slate-100 aria-current:bg-blue-50 aria-current:font-semibold aria-current:text-brand-dark-blue">
                    {item.name}
                    {selected ? <Check size={18} aria-hidden /> : <ChevronRight size={16} aria-hidden className="shrink-0 text-gray-400" />}
                  </Link>
                );
              })}
            </nav>
          </div>
          {guide && (
            <div className="border-t border-slate-200 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <Link href={archiveFilterPath(slug, { ...selection, il: city })} prefetch={false} scroll={false}
                onNavigate={close}
                className="flex min-h-11 items-center justify-center rounded-xl bg-brand-soft-blue px-4 text-sm font-semibold text-white">
                Sonuçları göster
              </Link>
            </div>
          )}
        </div>
      </dialog>
    </section>
  );
}
