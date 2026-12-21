'use client';

import { BusFront, LocateFixed, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import TransitNearbyDepartures from '@/components/transit/TransitNearbyDepartures';
import { useSavedTransit } from '@/components/transit/useSavedTransit';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import type { NearbyDeparturesStop } from '@/lib/transit/nearby-departures-contract';
import { getFavoriteStopId } from '@/lib/transit/saved-transit';
import type { PlannerLocation } from '@/lib/transit/share-url';
import type { IettStopSearchResult } from '@/services/iett-static';

type Selection = { anchor: PlannerLocation; stopCode?: string };
type Feedback = { kind: 'searching' | 'locating' } | { kind: 'error'; message: string };

const actionClass = 'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold whitespace-nowrap text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50 sm:px-3 sm:text-sm';

export default function HomeNearbyDepartures() {
  const searchId = useId();
  const activeRequest = useRef<AbortController | null>(null);
  const resultsTrigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<IettStopSearchResult[] | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const { saved, ready, isSaving, toggleStop } = useSavedTransit();

  useEffect(() => () => activeRequest.current?.abort(), []);

  function startRequest(kind: 'locating' | 'searching') {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setFeedback({ kind });
    setMatches(null);
    setSelection(null);
    return controller.signal;
  }

  function requestCurrentLocation(trigger: HTMLButtonElement) {
    const signal = startRequest('locating');
    if (!navigator.geolocation) {
      setFeedback({ kind: 'error', message: 'Konum bu tarayıcıda kullanılamıyor. Durak adı veya koduyla arayabilirsin.' });
      return;
    }

    requestCurrentPosition(
      navigator.geolocation,
      ({ coords }) => {
        resultsTrigger.current = trigger;
        setFeedback(null);
        setSelection({ anchor: { name: 'Konumum', latitude: coords.latitude, longitude: coords.longitude } });
      },
      (error) => {
        const message = error.code === 1
          ? 'Konum izni verilmedi. Durak adı veya koduyla arayabilirsin.'
          : 'Konum alınamadı. Durak adı veya koduyla arayabilirsin.';
        setFeedback({ kind: 'error', message });
      },
      { timeout: 10_000, maximumAge: 60_000 },
      () => !signal.aborted,
    );
  }

  async function searchStops(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    if (term.length < 2) return;
    const signal = startRequest('searching');

    try {
      const result = await fetch(`/api/iett/durak?${new URLSearchParams({ q: term })}`, { signal });
      if (!result.ok) throw new Error('Stop lookup failed');
      const stops: IettStopSearchResult[] = await result.json();
      if (!Array.isArray(stops)) throw new Error('Invalid stop data');
      if (signal.aborted) return;
      setFeedback(null);
      setMatches(stops);
    } catch {
      if (!signal.aborted) setFeedback({ kind: 'error', message: 'Durak araması şu anda yapılamıyor. Tekrar deneyin.' });
    }
  }

  function closeResults() {
    setSelection(null);
    requestAnimationFrame(() => {
      const trigger = resultsTrigger.current;
      (trigger?.isConnected ? trigger : searchInput.current)?.focus({ preventScroll: true });
    });
  }

  function toggleFavorite({ stopId, stopCode, name, coordinate }: NearbyDeparturesStop) {
    return toggleStop({
      id: getFavoriteStopId({ stopId, stopCode }),
      name, latitude: coordinate[0], longitude: coordinate[1], stopCode: stopCode ?? undefined,
    });
  }

  return (
    <section data-tip="nearby" aria-labelledby="home-nearby-heading" className="grid gap-2.5 rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id="home-nearby-heading" className="flex min-w-0 items-center gap-2 text-base font-bold text-brand-dark-blue sm:text-lg">
          <BusFront aria-hidden="true" className="size-5 shrink-0 text-brand-soft-blue" /> Yakındaki Seferler
        </h2>
        <button type="button" onClick={(event) => requestCurrentLocation(event.currentTarget)} disabled={feedback?.kind === 'locating'} className={actionClass}>
          <LocateFixed aria-hidden="true" className="size-4" /> Konumumu kullan
        </button>
      </div>

      <form role="search" aria-label="İETT durağı ara" onSubmit={searchStops} className="flex min-w-0 items-center gap-2">
        <label htmlFor={searchId} className="sr-only">Durak adı veya kodu</label>
        <input ref={searchInput} id={searchId} value={query} type="search" minLength={2} maxLength={80} required
          onChange={(event) => {
            setQuery(event.target.value);
            setMatches(null);
            if (feedback?.kind === 'searching') activeRequest.current?.abort();
            if (feedback?.kind !== 'locating') setFeedback(null);
          }}
          placeholder="Durak adı veya kodu" className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-sm text-gray-900 placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-brand-soft-blue" />
        <button type="submit" disabled={query.trim().length < 2 || feedback?.kind === 'searching'} className={actionClass}>
          <Search aria-hidden="true" className="size-4" /> Durak ara
        </button>
      </form>

      {feedback && (
        <p role="status" className={`text-sm ${feedback.kind === 'error' ? 'text-red-800' : 'text-gray-700'}`}>
          {feedback.kind === 'error' ? feedback.message : feedback.kind === 'locating' ? 'Konum alınıyor…' : 'Duraklar aranıyor…'}
        </p>
      )}
      {matches && (
        <div hidden={Boolean(selection)}>
          {matches.length ? (
            <ul aria-label="Bulunan İETT durakları" className="max-h-56 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded-xl border border-slate-200">
              {matches.map((stop) => (
                <li key={stop.stopCode}>
                  <button type="button" className="grid min-h-11 w-full items-center px-3 py-1.5 text-left hover:bg-blue-50 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
                    onClick={(event) => {
                      resultsTrigger.current = event.currentTarget;
                      setSelection({ anchor: stop, stopCode: stop.stopCode });
                    }}>
                    <span className="text-sm font-semibold wrap-break-word text-brand-dark-blue">{stop.name}</span>
                    <span className="text-xs text-gray-600">{stop.stopCode}{stop.district ? ` · ${stop.district}` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p role="status" className="text-sm text-gray-700">Eşleşen İETT durağı bulunamadı.</p>}
        </div>
      )}

      {selection && (
        <TransitNearbyDepartures compact anchor={selection.anchor}
          favoriteStopId={selection.stopCode ? `code:${selection.stopCode}` : undefined}
          favoriteStopIds={new Set(saved.stops.map(({ id }) => id))} favoritesDisabled={!ready || isSaving}
          onToggleFavoriteStop={toggleFavorite} onClose={closeResults} />
      )}
    </section>
  );
}
