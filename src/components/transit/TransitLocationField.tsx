import { useEffect, useId, useRef, useState, type Dispatch, type KeyboardEvent, type ReactNode } from 'react';
import { Briefcase, BusFront, TrainFront, House, Loader2, LocateFixed, LockKeyhole, MapPin, X, type LucideIcon } from 'lucide-react';
import { metroCode, stopCaption } from '@/lib/transit/metro-favorites';
import type { DistanceSuggestion } from '@/lib/transit/destination-suggestions';
import { formatTransitDistance } from '@/lib/transit/distance';
import type { PlannerAction, PlannerEndpoint, PlannerEndpointRole } from '@/lib/transit/presentation';
import type { SavedTransit } from '@/lib/transit/saved-transit';
import type { PlannerLocation } from '@/lib/transit/share-url';
import { useNearbyPredictions } from './useTransitLocationLookup';

export interface TransitLocationFieldProps extends PlannerEndpoint {
  role: PlannerEndpointRole;
  label?: string;
  hideLabel?: boolean;
  focusOnEntry?: boolean;
  distanceOrigin?: PlannerLocation;
  allowCurrentLocation: boolean;
  locked?: boolean;
  reserveStatusSpace?: boolean;
  savedLocations?: SavedTransit;
  sideAction?: ReactNode;
  className?: string;
  dispatch: Dispatch<PlannerAction>;
}

interface SavedLocationSuggestion {
  id: string;
  title: string;
  detail?: string;
  icon: LucideIcon;
  location: PlannerLocation;
}

type LocationSuggestion = DistanceSuggestion | SavedLocationSuggestion;

const shortcutOptions = [
  { key: 'home', title: 'Ev', icon: House },
  { key: 'work', title: 'İş', icon: Briefcase },
] as const;

function getSavedSuggestions({ places, stops }: SavedTransit): SavedLocationSuggestion[] {
  const suggestions = shortcutOptions.flatMap(({ key, title, icon }) => {
    const location = places[key];
    return location ? [{ id: `shortcut:${key}`, title, detail: location.name, icon, location }] : [];
  });
  return [
    ...suggestions,
    ...stops.map(stop => ({
      id: `favorite:${stop.id}`, title: stop.name, detail: stopCaption(stop),
      icon: metroCode(stop.id) ? TrainFront : BusFront,
      location: { name: stop.name, latitude: stop.latitude, longitude: stop.longitude },
    })),
  ];
}

export default function TransitLocationField({
  role, label = role === 'origin' ? 'Başlangıç' : 'Hedef', hideLabel, focusOnEntry, value, query, lookup, allowCurrentLocation,
  locked, reserveStatusSpace, savedLocations, sideAction, className = '', distanceOrigin, dispatch,
}: TransitLocationFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusOnEntry && document.activeElement === document.body) input.current?.focus({ preventScroll: true });
  }, [focusOnEntry]);
  // A link from site search can show its choices without focusing an input
  // and bringing up the mobile keyboard behind the location permission dialog.
  const [visibility, setOpen] = useState<boolean | 'initial'>(lookup.kind === 'search' ? 'initial' : false);
  const open = visibility === 'initial' ? lookup.kind === 'search' || lookup.kind === 'suggestions' : visibility;
  const [activeKey, setActiveKey] = useState<string>();
  const listId = `${id}-suggestions`;
  const statusId = `${id}-status`;
  const canShowSaved = !locked && lookup.kind === 'idle' && (!query.trim() || value !== null);
  const predictions = useNearbyPredictions(lookup, open ? distanceOrigin : undefined);
  const suggestions: LocationSuggestion[] = lookup.kind === 'suggestions' ? predictions
    : canShowSaved && savedLocations ? getSavedSuggestions(savedLocations) : [];
  const activeIndex = suggestions.findIndex(item => item.id === activeKey);
  const hasDistances = predictions[0]?.distanceMeters !== undefined;
  const allMeasured = hasDistances && predictions.every(item => item.distanceMeters !== undefined);
  const stationList = predictions[0]?.id.startsWith('marmaray:');
  const expanded = !locked && open && suggestions.length > 0;
  const active = expanded && suggestions[activeIndex];
  const activeId = active ? `${listId}-${activeIndex}` : undefined;

  useEffect(() => {
    if (visibility !== 'initial' || !open) return;
    const field = input.current?.parentElement;
    function dismiss(event: Event) {
      if (event.target instanceof Element && !event.target.closest('dialog') && !field?.contains(event.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [visibility, open]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function closeSuggestions() {
    setOpen(false);
    setActiveKey(undefined);
  }

  function choosePlace(suggestion: LocationSuggestion) {
    closeSuggestions();
    if ('location' in suggestion) dispatch({ type: 'select-map-point', role, value: suggestion.location });
    else dispatch({ type: 'choose-place', role, placeId: suggestion.id });
  }

  function editLocation(text: string) {
    setActiveKey(undefined);
    setOpen(true);
    dispatch({ type: 'edit-location', role, query: text });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      closeSuggestions();
    } else if (event.key === 'Enter' && active) {
      event.preventDefault();
      choosePlace(active);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length > 0) {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const from = active ? activeIndex : (direction === 1 ? -1 : 0);
      const nextIndex = (from + direction + suggestions.length) % suggestions.length;
      setOpen(true);
      setActiveKey(suggestions[nextIndex].id);
    }
  }

  const locating = lookup.kind === 'geolocation';
  const trailingPadding = allowCurrentLocation ? (query ? 'pr-20' : 'pr-10') : (query ? 'pr-10' : 'pr-3');
  let message = '';
  if (lookup.kind === 'search' && open) message = 'Yer aranıyor…';
  if (lookup.kind === 'suggestions' && open && suggestions.length === 0) message = 'Yer bulunamadı.';
  if (lookup.kind === 'details') message = 'Konum alınıyor…';
  if (locating) message = 'Konumunuz alınıyor…';
  if (lookup.kind === 'error') message = lookup.message;

  return (
    <div className={`min-w-0 ${sideAction ? 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1.5' : ''} ${className}`}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'col-span-full mb-1 block text-sm font-semibold text-gray-800'}>{label}</label>
      <div className="relative min-w-0">
        {locked
          ? <LockKeyhole aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-gray-500" />
          : <MapPin aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-gray-500" />}
        {locked ? (
          <input
            id={id}
            type="text"
            readOnly
            value={value?.name ?? ''}
            title={value?.name}
            className="min-h-10 w-full truncate rounded-xl border border-gray-200 bg-gray-50 pr-3 pl-9 text-sm text-gray-800 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
          />
        ) : (
          <>
            <input
              ref={input}
              id={id}
              type="text"
              role="combobox"
              aria-expanded={expanded}
              aria-autocomplete="list"
              aria-controls={expanded ? listId : undefined}
              aria-activedescendant={activeId}
              aria-describedby={message ? statusId : undefined}
              autoComplete="off"
              placeholder="Durak, adres veya yer ara"
              value={query}
              onChange={(event) => editLocation(event.target.value)}
              onFocus={() => setOpen(true)}
              onClick={() => { if (canShowSaved && suggestions.length) setOpen(true); }}
              onBlur={closeSuggestions}
              onKeyDown={handleKeyDown}
              className={`min-h-11 w-full rounded-xl border border-gray-200 bg-white ${trailingPadding} pl-9 text-base md:text-sm text-gray-900 placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-brand-soft-blue`}
            />
            <div className="absolute inset-y-0 right-0 flex items-center">
              {allowCurrentLocation && (
                <button
                  type="button"
                  aria-label={`Konumum (${label})`}
                  title="Konumumu kullan"
                  disabled={locating}
                  onClick={() => dispatch({ type: 'locate', role })}
                  className="grid h-full w-10 place-items-center text-brand-soft-blue hover:text-brand-orange focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-60"
                >
                  {locating
                    ? <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                    : <LocateFixed aria-hidden="true" className="size-4" />}
                </button>
              )}
              {query && (
                <button
                  type="button"
                  aria-label={`${label} alanını temizle`}
                  className="grid h-full w-10 place-items-center rounded-r-xl text-gray-500 hover:text-gray-800 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
                  onClick={() => { input.current?.focus(); editLocation(''); }}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>
            {expanded && (
              <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
                {(hasDistances || stationList) && (
                  <div className="flex items-center justify-between gap-1 border-b border-gray-100 bg-gray-50 px-3 py-1.5 text-xs text-gray-600">
                    <span>{hasDistances ? 'Kuş uçuşu mesafe' : 'Marmaray istasyonları'}</span>
                    {stationList && <span>© OpenStreetMap</span>}
                  </div>
                )}
                <ul
                  id={listId}
                  role="listbox"
                  aria-label={`${label} konum önerileri`}
                  className="max-h-56 overflow-y-auto overscroll-contain"
                >
                  {suggestions.map((suggestion, index) => (
                    <li key={suggestion.id} role="presentation">
                      <button
                        id={`${listId}-${index}`}
                        type="button"
                        role="option"
                        aria-selected={index === activeIndex}
                        tabIndex={-1}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choosePlace(suggestion)}
                        className="w-full border-b border-gray-100 px-3 py-2.5 text-left text-sm text-gray-800 hover:bg-gray-50 aria-selected:bg-brand-light-blue/40"
                      >
                        {'location' in suggestion ? (
                          <span className="flex items-center gap-2 text-brand-dark-blue">
                            <suggestion.icon aria-hidden="true" className="size-4 shrink-0" />
                            <span className="grid min-w-0 gap-0.5">
                              <span className="leading-snug font-semibold wrap-break-word">{suggestion.title}</span>
                              {suggestion.detail && <span className="text-xs leading-snug text-gray-600 wrap-break-word">{suggestion.detail}</span>}
                            </span>
                          </span>
                        ) : suggestion.distanceMeters === undefined ? suggestion.description : (
                          <span className="flex items-start justify-between gap-2">
                            <span className="grid min-w-0 gap-1 wrap-break-word">
                              {index === 0 && allMeasured && (
                                <span className="w-fit rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">En yakın</span>
                              )}
                              <span className={index === 0 ? 'font-semibold' : undefined}>{suggestion.description}</span>
                            </span>
                            <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-brand-dark-blue tabular-nums">
                              <span className="sr-only">Kuş uçuşu </span>{formatTransitDistance(suggestion.distanceMeters)}
                            </span>
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
      {sideAction}
      <p id={statusId} role="status" className={`col-span-full text-sm ${reserveStatusSpace ? 'min-h-5' : ''} ${lookup.kind === 'error' ? 'text-red-700' : 'text-gray-600'}`}>
        {message}
      </p>
    </div>
  );
}
