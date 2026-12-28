'use client';

import { Briefcase, House, Plus, Star, WifiOff } from 'lucide-react';
import { offlineTransitRouteUrl } from '@/lib/transit/offline-route';
import type { SavedTransit } from '@/lib/transit/saved-transit';
import { buildTransitPlannerDestinationUrl } from '@/lib/transit/share-url';

const places = [
  { key: 'home', label: 'Ev', Icon: House },
  { key: 'work', label: 'İş', Icon: Briefcase },
] as const;

const shortcutClass = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold whitespace-nowrap text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:opacity-50 sm:px-3 sm:text-sm';

interface HomeTransitShortcutsProps {
  saved: SavedTransit;
  ready: boolean;
  hasOfflineRoute: boolean;
}

export default function HomeTransitShortcuts({
  saved, ready, hasOfflineRoute,
}: HomeTransitShortcutsProps) {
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
        <a href="#favori-duraklar" className={shortcutClass}>
          <Star aria-hidden="true" className={`size-4 shrink-0 ${saved.stops.length ? 'fill-amber-300 text-amber-700' : ''}`} />
          Favori Duraklar
        </a>
        {hasOfflineRoute && (
          <a href={offlineTransitRouteUrl} className={shortcutClass}>
            <WifiOff aria-hidden="true" className="size-4 shrink-0" /> Kayıtlı rotayı aç
          </a>
        )}
      </div>
    </div>
  );
}
