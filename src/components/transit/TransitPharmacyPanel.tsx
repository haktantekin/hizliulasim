'use client';

import { Clock3, LoaderCircle, LocateFixed, MapPin, Phone, Pill, Route, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import PharmacySource from '@/components/pharmacies/PharmacySource';
import { placeRoute } from '@/lib/maps/road-url';
import { slugify } from '@/lib/slugify';
import { formatDutyPharmacyDistance, dutyScheduleLabel, hasDutyPharmacyCoordinates, type DutyPharmacy } from '@/lib/transit/duty-pharmacies';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';

interface TransitPharmacyPanelProps {
  pharmacies: readonly DutyPharmacy[];
  automaticUnavailable: boolean;
  status: 'loading' | 'ready' | 'error';
  nearbyStatus: 'idle' | 'locating' | 'ready' | 'error';
  nearbyMessage: string;
  distanceById?: ReadonlyMap<string, number>;
  onRetry: () => void;
  onClose: () => void;
  onFindNearby: () => void;
  onClearNearby: () => void;
  onShowOnMap: (pharmacy: DutyPharmacy) => void;
  onRouteTo: (pharmacy: DutyPharmacy) => void;
}

export default function TransitPharmacyPanel({
  pharmacies, automaticUnavailable, status, nearbyStatus, nearbyMessage, distanceById,
  onRetry, onClose, onFindNearby, onClearNearby, onShowOnMap, onRouteTo,
}: TransitPharmacyPanelProps) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [limit, setLimit] = useState(24);
  const [query, setQuery] = useState('');
  const nearby = nearbyStatus === 'ready';
  const locating = nearbyStatus === 'locating';
  const available = nearby ? pharmacies.filter((pharmacy) => (
    hasDutyPharmacyCoordinates(pharmacy) && distanceById?.has(pharmacy.id)
  )) : pharmacies;
  const searchWords = slugify(query).split('-').filter(Boolean);
  const visible = searchWords.length ? available.filter(({ name, province, district }) => {
    const searchable = slugify(`${name} ${province} ${district}`);
    return searchWords.every((word) => searchable.includes(word));
  }) : available;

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
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <button type="button" aria-pressed={nearby} aria-busy={locating} disabled={locating || status !== 'ready'}
            onClick={nearby ? onClearNearby : onFindNearby}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-60 ${nearby ? 'border-brand-soft-blue bg-blue-100' : 'border-slate-200 hover:bg-blue-50'}`}>
            {locating
              ? <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
              : <LocateFixed aria-hidden="true" className="size-4 shrink-0" />}
            Yakınımdaki Nöbetçi Eczaneler
          </button>
          {nearby && (
            <button type="button" onClick={onClearNearby}
              className="min-h-9 rounded-lg px-2 text-xs font-semibold text-brand-soft-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
              Tümünü göster
            </button>
          )}
        </div>
        {nearbyMessage && (
          <p role={nearbyStatus === 'error' ? 'alert' : 'status'}
            className={`mb-2 text-xs ${nearbyStatus === 'error' ? 'text-red-800' : 'text-gray-700'}`}>
            {nearbyMessage}
          </p>
        )}
        {status === 'ready' && (available.length > 1 || query.length > 0) && (
          <input type="search" value={query} onChange={(event) => { setLimit(24); setQuery(event.target.value); }}
            aria-label="Eczane, il veya ilçe ara" placeholder="Eczane, il veya ilçe ara"
            className="min-h-10 w-full rounded-lg border border-slate-200 px-2.5 text-sm text-gray-800 placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-brand-soft-blue" />
        )}
      </header>

      <div className="min-h-0 overflow-y-auto overscroll-contain p-2.5">
        {status === 'ready' && <div className="mb-2"><PharmacySource /></div>}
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
            {visible.slice(0, limit).map((pharmacy) => {
              const { id, name, district, province, address, phone } = pharmacy;
              const hours = dutyScheduleLabel(pharmacy);
              const distanceMeters = nearby ? distanceById?.get(id) : undefined;
              const distance = distanceMeters === undefined ? null : formatDutyPharmacyDistance(distanceMeters);
              return (
                <li key={id} className="min-w-0 space-y-1.5 rounded-xl border border-gray-200 bg-slate-50 px-3 py-2">
                  <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                    <div className="min-w-0">
                      <h3 className="text-sm leading-snug font-bold wrap-break-word text-brand-dark-blue">{name}</h3>
                      <p className="text-xs leading-snug wrap-break-word text-gray-600">{district} / {province}</p>
                    </div>
                    {distance && (
                      <span className="text-xs whitespace-nowrap text-gray-600 tabular-nums" title="Kuş uçuşu uzaklık">
                        <span className="sr-only">Yaklaşık </span><span aria-hidden="true">~</span>{distance} kuş uçuşu
                      </span>
                    )}
                  </div>
                  <p className="text-sm leading-snug wrap-break-word text-gray-800">{address}</p>
                  {[phone, pharmacy.alternatePhone].map(number => number && (
                    <p key={number} className="flex items-start gap-1.5 text-xs leading-snug text-gray-700">
                      <Phone aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                      <a href={'tel:' + number.replace(/[^0-9+]/g, '')} className="min-w-0 wrap-break-word underline"><span className="sr-only">Telefon </span>{number}</a>
                    </p>
                  ))}
                  {hours && (
                    <p className="flex items-start gap-1.5 text-xs leading-snug text-gray-700 tabular-nums">
                      <Clock3 aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                      <span className="min-w-0 wrap-break-word"><span className="sr-only">Açılış ve kapanış </span>{hours}</span>
                    </p>
                  )}
                  {hasDutyPharmacyCoordinates(pharmacy) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" onClick={() => onShowOnMap(pharmacy)} aria-label={`${name} konumunu haritada göster`}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-brand-soft-blue hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
                        <MapPin aria-hidden="true" className="size-4 shrink-0 text-red-700" /> Haritada göster
                      </button>
                      {coordinatesInRouteSearchArea(pharmacy.latitude, pharmacy.longitude) ? (
                        <button type="button" onClick={() => onRouteTo(pharmacy)} aria-label={`Yol Tarifi Al: ${name}`}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2 text-xs font-semibold text-brand-dark-blue hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
                          <Route aria-hidden="true" className="size-4 shrink-0" /> Yol Tarifi Al
                        </button>
                      ) : (
                        <a href={placeRoute(pharmacy)} aria-label={pharmacy.name + ' için yol tarifi al'}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2 text-xs font-semibold text-brand-dark-blue">
                          <Route aria-hidden="true" className="size-4 shrink-0" /> Yol Tarifi Al
                        </a>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (available.length > 0 || !automaticUnavailable) && (
          <p role="status" className="p-1 text-sm text-gray-700">
            {searchWords.length ? 'Aramaya uygun eczane bulunamadı.'
              : nearby ? 'Yakınınızda nöbetçi eczane bulunamadı.' : 'Henüz nöbetçi eczane kaydı yok.'}
          </p>
        ))}
        {status === 'ready' && visible.length > limit && (
          <button type="button" onClick={() => setLimit(count => count + 24)}
            className="min-h-11 w-full text-sm font-semibold text-brand-soft-blue">Daha fazla göster</button>
        )}
        {status === 'ready' && visible.some(({ id }) => id.startsWith('ibb-')) && (
          <p className="px-1 pt-2 text-xs text-gray-600">Otomatik kayıtların kaynağı İstanbul Eczacı Odası ve İBB Şehir Haritası.</p>
        )}
      </div>
    </section>
  );
}
