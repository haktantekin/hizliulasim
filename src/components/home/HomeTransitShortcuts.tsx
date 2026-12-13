'use client';

import { Briefcase, BusFront, House, Navigation, Plus, Star, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import TransitNearbyDepartures from '@/components/transit/TransitNearbyDepartures';
import type { NearbyDeparturesStop } from '@/lib/transit/nearby-departures-contract';
import { offlineTransitRouteUrl } from '@/lib/transit/offline-route';
import { getFavoriteStopId, type SavedTransit, type SavedTransitStop } from '@/lib/transit/saved-transit';
import { buildTransitPlannerDestinationUrl } from '@/lib/transit/share-url';

const places = [
  { key: 'home', label: 'Ev', Icon: House },
  { key: 'work', label: 'İş', Icon: Briefcase },
] as const;

const shortcutClass = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold whitespace-nowrap text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:opacity-50 sm:px-3 sm:text-sm';
const actionClass = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-soft-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

interface HomeTransitShortcutsProps {
  saved: SavedTransit;
  ready: boolean;
  error: string | null;
  retry: () => void;
  toggleStop: (stop: SavedTransitStop) => Promise<boolean>;
  isSaving: boolean;
  hasOfflineRoute: boolean;
}

export default function HomeTransitShortcuts({
  saved, ready, error, retry, toggleStop, isSaving, hasOfflineRoute,
}: HomeTransitShortcutsProps) {
  const favoritesId = useId();
  const departuresId = useId();
  const favoritesTrigger = useRef<HTMLButtonElement>(null);
  const departuresTrigger = useRef<HTMLButtonElement>(null);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const selectedStop = saved.stops.find(({ id }) => id === selectedStopId);

  function toggleFavorites() {
    setFavoritesOpen(!favoritesOpen);
    setSelectedStopId(null);
  }

  function closeDepartures() {
    setSelectedStopId(null);
    departuresTrigger.current?.focus({ preventScroll: true });
  }

  async function toggleFavorite({ stopId, stopCode, name, coordinate }: NearbyDeparturesStop) {
    const [latitude, longitude] = coordinate;
    const success = await toggleStop({
      id: getFavoriteStopId({ stopId, stopCode }), name, latitude, longitude, stopCode: stopCode ?? undefined,
    });
    if (success) {
      setSelectedStopId(null);
      favoritesTrigger.current?.focus({ preventScroll: true });
    }
    return success;
  }

  return (
    <div className="grid gap-2">
      <div role="group" aria-label="Kayıtlı yer kısayolları" className="flex flex-wrap items-center gap-1.5">
        {places.map(({ key, label, Icon }) => {
          const place = saved.places[key];
          const content = (
            <>
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {label}
              {ready && !place && <Plus aria-hidden="true" className="size-3 shrink-0 text-gray-500" />}
            </>
          );
          if (!ready) return <button key={key} type="button" disabled className={shortcutClass}>{content}</button>;

          return (
            <a
              key={key}
              href={place ? buildTransitPlannerDestinationUrl(place) : `/yol-tarifi?shortcut=${key}`}
              title={place ? `${label} adresine yol tarifi` : `${label} adresi ekle`}
              className={shortcutClass}
            >
              {content}
            </a>
          );
        })}
        <button
          ref={favoritesTrigger}
          type="button"
          aria-expanded={favoritesOpen}
          aria-controls={favoritesId}
          onClick={toggleFavorites}
          className={`${shortcutClass} aria-expanded:border-blue-200 aria-expanded:bg-blue-50`}
        >
          <Star aria-hidden="true" className={`size-4 shrink-0 ${saved.stops.length ? 'fill-amber-300 text-amber-700' : ''}`} />
          Favori Duraklar
        </button>
        {hasOfflineRoute && (
          <a href={offlineTransitRouteUrl} className={shortcutClass}>
            <WifiOff aria-hidden="true" className="size-4 shrink-0" /> Kayıtlı rotayı aç
          </a>
        )}
      </div>

      <div id={favoritesId} hidden={!favoritesOpen}>
        {favoritesOpen && (
          <div className="grid gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
            {error ? (
              <div className="rounded-lg bg-red-50 px-2 text-sm text-red-800">
                <p role="alert" className="pt-2">{error}</p>
                <button type="button" onClick={retry} className={actionClass}>Tekrar dene</button>
              </div>
            ) : !ready ? (
              <p role="status" className="text-sm text-gray-600">Kayıtlar yükleniyor…</p>
            ) : saved.stops.length ? (
              <ul aria-label="Kayıtlı duraklar" className="max-h-48 divide-y divide-slate-100 overflow-y-auto overscroll-contain">
                {saved.stops.map((stop) => (
                  <li key={stop.id} className="flex items-center gap-1 py-0.5">
                    <button
                      type="button"
                      aria-label={`${stop.name} durağının yaklaşan seferleri`}
                      aria-expanded={selectedStopId === stop.id}
                      aria-controls={selectedStopId === stop.id ? departuresId : undefined}
                      onClick={(event) => {
                        departuresTrigger.current = event.currentTarget;
                        setSelectedStopId(selectedStopId === stop.id ? null : stop.id);
                      }}
                      className={`${actionClass} min-w-0 flex-1 text-left aria-expanded:bg-blue-50`}
                    >
                      <BusFront aria-hidden="true" className="size-4 shrink-0" />
                      <span className="min-w-0">
                        <span className="block truncate" title={stop.name}>{stop.name}</span>
                        {stop.stopCode && <span className="block text-xs text-gray-600">Durak {stop.stopCode}</span>}
                      </span>
                    </button>
                    <a
                      href={buildTransitPlannerDestinationUrl(stop)}
                      aria-label={`${stop.name} durağına yol tarifi`}
                      title={`${stop.name} durağına yol tarifi`}
                      className={`${actionClass} shrink-0 whitespace-nowrap`}
                    >
                      <Navigation aria-hidden="true" className="size-4 shrink-0" /> <span className="max-[360px]:sr-only">Yol Tarifi</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-sm text-gray-600">
                <p>Yakındaki Seferler’de yıldızı kullanarak durak kaydedebilirsin.</p>
                <Link href="/yol-tarifi" prefetch={false} className={actionClass}>Yol Tarifi’ni aç</Link>
              </div>
            )}

            {selectedStop && (
              <div id={departuresId} className="max-h-64 overflow-y-auto overscroll-contain rounded-xl border border-slate-200">
                <TransitNearbyDepartures
                  key={selectedStop.id}
                  anchor={selectedStop}
                  favoriteStopId={selectedStop.id}
                  favoriteStopIds={new Set(saved.stops.map(({ id }) => id))}
                  favoritesDisabled={!ready || isSaving}
                  onToggleFavoriteStop={toggleFavorite}
                  onClose={closeDepartures}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
