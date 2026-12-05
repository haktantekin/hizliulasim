'use client';

import { Clock3, LoaderCircle, MapPin, Phone, Pill, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { slugify } from '@/lib/slugify';
import { formatDutyPharmacyHours, type DutyPharmacy } from '@/lib/transit/duty-pharmacies';

interface TransitPharmacyPanelProps {
  pharmacies: readonly DutyPharmacy[];
  automaticUnavailable: boolean;
  status: 'loading' | 'ready' | 'error';
  onRetry: () => void;
  onClose: () => void;
  onShowOnMap: (pharmacy: DutyPharmacy) => void;
}

export default function TransitPharmacyPanel({
  pharmacies, automaticUnavailable, status, onRetry, onClose, onShowOnMap,
}: TransitPharmacyPanelProps) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState('');
  const searchWords = slugify(query).split('-').filter(Boolean);
  const visible = searchWords.length ? pharmacies.filter(({ name, province, district }) => {
    const searchable = slugify(`${name} ${province} ${district}`);
    return searchWords.every((word) => searchable.includes(word));
  }) : pharmacies;

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section
      aria-labelledby={headingId}
      className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)]"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="border-b border-gray-100 px-3 pt-1.5 pb-2 text-brand-dark-blue">
        <div className="flex items-center gap-2">
          <Pill aria-hidden="true" className="size-4 shrink-0 text-red-700" />
          <h2 ref={heading} id={headingId} tabIndex={-1} className="min-w-0 flex-1 rounded-sm text-base font-bold focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
            Nöbetçi Eczaneler
          </h2>
          <button type="button" onClick={onClose} aria-label="Nöbetçi eczaneleri kapat" title="Kapat"
            className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        {status === 'ready' && (pharmacies.length > 1 || query.length > 0) && (
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            aria-label="Eczane, il veya ilçe ara" placeholder="Eczane, il veya ilçe ara"
            className="min-h-10 w-full rounded-lg border border-slate-200 px-2.5 text-sm text-gray-800 placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-brand-soft-blue" />
        )}
      </header>

      <div className="min-h-0 overflow-y-auto overscroll-contain p-2.5">
        {status === 'ready' && automaticUnavailable && (
          <p role="status" className="mb-2 rounded-lg bg-amber-50 px-2.5 py-2 text-sm text-amber-900">Otomatik eczane listesi geçici olarak alınamıyor.</p>
        )}
        {status === 'loading' && (
          <p role="status" className="flex items-center gap-2 p-1 text-sm text-gray-700">
            <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" /> Eczaneler yükleniyor…
          </p>
        )}
        {status === 'error' && (
          <div className="rounded-lg bg-red-50 px-2.5 py-2 text-sm text-red-800">
            <p role="alert">Eczane listesi şu anda alınamadı.</p>
            <button type="button" onClick={onRetry} className="min-h-10 rounded font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
              Tekrar dene
            </button>
          </div>
        )}
        {status === 'ready' && (visible.length ? (
          <ul aria-label="Nöbetçi eczane listesi" className="grid gap-2">
            {visible.map((pharmacy) => {
              const { id, name, district, province, address, phone, opensAt, closesAt, latitude, longitude } = pharmacy;
              const hours = formatDutyPharmacyHours(opensAt, closesAt);
              return (
                <li key={id} className="min-w-0 space-y-1.5 rounded-xl border border-gray-200 bg-slate-50 px-3 py-2">
                  <div>
                    <h3 className="text-sm leading-snug font-bold wrap-break-word text-brand-dark-blue">{name}</h3>
                    <p className="text-xs leading-snug wrap-break-word text-gray-600">{district} / {province}</p>
                  </div>
                  <p className="text-sm leading-snug wrap-break-word text-gray-800">{address}</p>
                  {phone && (
                    <p className="flex items-start gap-1.5 text-xs leading-snug text-gray-700">
                      <Phone aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                      <span className="min-w-0 wrap-break-word"><span className="sr-only">Telefon </span>{phone}</span>
                    </p>
                  )}
                  {hours && (
                    <p className="flex items-start gap-1.5 text-xs leading-snug text-gray-700 tabular-nums">
                      <Clock3 aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                      <span className="min-w-0 wrap-break-word"><span className="sr-only">Açılış ve kapanış </span>{hours}</span>
                    </p>
                  )}
                  {latitude !== null && longitude !== null && (
                    <button type="button" onClick={() => onShowOnMap(pharmacy)} aria-label={`${name} konumunu haritada göster`}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-brand-soft-blue hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
                      <MapPin aria-hidden="true" className="size-4 shrink-0 text-red-700" /> Haritada göster
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (pharmacies.length > 0 || !automaticUnavailable) && (
          <p role="status" className="p-1 text-sm text-gray-700">
            {pharmacies.length ? 'Aramaya uygun eczane bulunamadı.' : 'Henüz nöbetçi eczane kaydı yok.'}
          </p>
        ))}
        {status === 'ready' && visible.some(({ id }) => id.startsWith('ibb-')) && (
          <p className="px-1 pt-2 text-xs text-gray-600">Otomatik kayıtların kaynağı İstanbul Eczacı Odası ve İBB Şehir Haritası.</p>
        )}
      </div>
    </section>
  );
}
