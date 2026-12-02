'use client';

import { BusFront, LoaderCircle, RefreshCw, Star, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { NearbyDeparturesResponse, NearbyDeparturesStop } from '@/lib/transit/nearby-departures-contract';
import { getFavoriteStopId } from '@/lib/transit/saved-transit';

interface TransitNearbyDeparturesProps {
  anchor: { latitude: number; longitude: number; name: string };
  favoriteStopIds: ReadonlySet<string>;
  favoritesDisabled: boolean;
  onToggleFavoriteStop: (stop: NearbyDeparturesStop) => Promise<boolean>;
  onClose: () => void;
}

type RequestResult = { key: string } & (
  { kind: 'success'; stops: NearbyDeparturesStop[] }
  | { kind: 'outside' | 'error' }
);

const istanbulTime = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul',
});
const meters = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const kilometers = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

const iconButton = 'grid size-10 shrink-0 place-items-center rounded-lg text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

function StopDepartures({ stop, now, isFavorite, favoritesDisabled, onToggleFavoriteStop }: {
  stop: NearbyDeparturesStop;
  now: number;
  isFavorite: boolean;
  favoritesDisabled: boolean;
  onToggleFavoriteStop: TransitNearbyDeparturesProps['onToggleFavoriteStop'];
}) {
  const errorId = useId();
  const [favoriteError, setFavoriteError] = useState(false);
  const distance = stop.distanceMeters < 1_000
    ? `${meters.format(stop.distanceMeters)} m`
    : `${kilometers.format(stop.distanceMeters / 1_000)} km`;
  const upcoming = stop.departures.filter(({ departureAt }) => Date.parse(departureAt) >= now);

  return (
    <li className="overflow-hidden rounded-xl border border-gray-200">
      <div className="flex items-start gap-2 bg-slate-50 px-3 py-2 text-brand-dark-blue">
        <BusFront aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm leading-snug font-bold wrap-break-word">{stop.name}</h3>
          {stop.stopCode && <p className="text-xs text-gray-600">Durak {stop.stopCode}</p>}
        </div>
        <span className="shrink-0 self-center text-xs whitespace-nowrap text-gray-600" title="Kuş uçuşu uzaklık">
          <span className="sr-only">Kuş uçuşu </span>{distance}
        </span>
        <button
          type="button"
          title={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
          aria-label={`Favori durak ${stop.name}${stop.stopCode ? ` (${stop.stopCode})` : ''}`}
          aria-pressed={isFavorite}
          aria-describedby={favoriteError ? errorId : undefined}
          disabled={favoritesDisabled}
          onClick={async () => setFavoriteError(!await onToggleFavoriteStop(stop))}
          className={`${iconButton} disabled:opacity-50`}
        >
          <Star aria-hidden="true" className={`size-5 ${isFavorite ? 'fill-amber-400 text-amber-700' : ''}`} />
        </button>
      </div>
      {favoriteError && (
        <p id={errorId} role="alert" className="border-b border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800">
          Favori kaydı güncellenemedi. Tekrar deneyin.
        </p>
      )}
      {upcoming.length > 0 ? (
        <ul className="divide-y divide-gray-100 px-3" aria-label={`${stop.name} yaklaşan seferleri`}>
          {upcoming.map(({ lineCode, direction, departureAt, source }) => {
            const departure = new Date(departureAt);
            const minutes = Math.ceil((departure.getTime() - now) / 60_000);
            return (
              <li key={`${lineCode}-${direction}-${departureAt}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 py-2">
                <strong className="rounded-md bg-brand-light-blue/40 px-1.5 py-0.5 text-xs text-brand-dark-blue">{lineCode}</strong>
                <span className="text-sm leading-snug text-gray-800 wrap-break-word">
                  <span className="sr-only">Yön </span>{direction}
                </span>
                <div className="grid justify-items-end gap-0.5 whitespace-nowrap tabular-nums">
                  <time dateTime={departureAt} className="text-sm leading-tight font-bold text-brand-dark-blue">{istanbulTime.format(departure)}</time>
                  <span className="flex items-center gap-1 text-[11px] leading-tight text-gray-600">
                    {minutes === 0 ? 'Şimdi' : `${minutes} dk`}
                    <span className={`rounded px-1 py-0.5 font-semibold ${source === 'live' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                      {source === 'live' ? 'Canlı' : 'Planlı'}
                    </span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-3 py-2 text-sm text-gray-600">Yaklaşan sefer bulunamadı.</p>
      )}
    </li>
  );
}

export default function TransitNearbyDepartures({
  anchor, favoriteStopIds, favoritesDisabled, onToggleFavoriteStop, onClose,
}: TransitNearbyDeparturesProps) {
  const { name, latitude, longitude } = anchor;
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<RequestResult | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const requestKey = `${latitude},${longitude}:${attempt}`;
  const current = response?.key === requestKey ? response : null;
  const retry = () => {
    heading.current?.focus({ preventScroll: true });
    setAttempt((previous) => previous + 1);
  };

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [latitude, longitude, name]);

  useEffect(() => {
    function tick() {
      if (!document.hidden) setNow(Date.now());
    }
    const clock = window.setInterval(tick, 15_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ lat: latitude.toFixed(5), lng: longitude.toFixed(5) });
    void (async () => {
      try {
        const result = await fetch(`/api/transit/nearby-departures?${params}`, { signal: controller.signal, cache: 'no-store' });
        if (controller.signal.aborted) return;
        if (result.status === 400) {
          setResponse({ key: requestKey, kind: 'outside' });
          return;
        }
        if (!result.ok) throw new Error('Sefer bilgisi alınamadı.');
        const data: NearbyDeparturesResponse = await result.json();
        if (!Array.isArray(data.stops)) throw new Error('Geçersiz sefer bilgisi.');
        if (!controller.signal.aborted) {
          setNow(Date.now());
          setResponse({ key: requestKey, kind: 'success', stops: data.stops });
        }
      } catch {
        if (!controller.signal.aborted) setResponse({ key: requestKey, kind: 'error' });
      }
    })();
    return () => controller.abort();
  }, [latitude, longitude, requestKey]);

  return (
    <section
      aria-labelledby={headingId}
      className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)]"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="flex items-start gap-1 border-b border-gray-100 px-3 pt-2 pb-1.5">
        <div className="min-w-0 flex-1 self-center">
          <h2 ref={heading} id={headingId} tabIndex={-1} className="w-fit rounded-sm text-base font-bold text-brand-dark-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
            Yakındaki seferler
          </h2>
          <p className="truncate text-xs text-gray-600" title={name}>{name} · İETT</p>
        </div>
        {current?.kind === 'success' && (
          <button type="button" aria-label="Seferleri yenile" title="Seferleri yenile" onClick={retry} className={iconButton}>
            <RefreshCw aria-hidden="true" className="size-4" />
          </button>
        )}
        <button type="button" aria-label="Yakındaki seferleri kapat" title="Kapat" onClick={onClose} className={iconButton}>
          <X aria-hidden="true" className="size-5" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-2.5">
        <div role="status" className={current?.kind === 'success' && current.stops.length > 0 ? 'sr-only' : undefined}>
          {!current && (
            <p className="flex items-center gap-2 p-1 text-sm text-gray-700">
              <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Seferler yükleniyor…
            </p>
          )}
          {current?.kind === 'success' && <p className="p-1 text-sm text-gray-700">{current.stops.length ? `${current.stops.length} yakın İETT durağı bulundu.` : 'Bu konumun yakınında İETT durağı bulunamadı.'}</p>}
          {current?.kind === 'outside' && <p className="p-1 text-sm text-gray-700">Yakındaki seferler İstanbul’daki İETT durakları için gösteriliyor.</p>}
          {current?.kind === 'error' && <p className="p-1 text-sm text-gray-700">Sefer bilgisi şu anda alınamadı.</p>}
        </div>
        {current?.kind === 'error' && (
          <button type="button" onClick={retry} className="min-h-10 rounded px-1 text-sm font-semibold text-brand-soft-blue underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">Tekrar dene</button>
        )}
        {current?.kind === 'success' && current.stops.length > 0 && (
          <ol className="grid gap-2" aria-label="Yakındaki İETT durakları">
            {current.stops.map((stop) => (
              <StopDepartures
                key={stop.stopId}
                stop={stop}
                now={now}
                isFavorite={favoriteStopIds.has(getFavoriteStopId(stop))}
                favoritesDisabled={favoritesDisabled}
                onToggleFavoriteStop={onToggleFavoriteStop}
              />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
