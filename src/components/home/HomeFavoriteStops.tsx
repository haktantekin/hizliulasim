'use client';

import { useQuery } from '@tanstack/react-query';
import { BusFront, ChevronRight, Clock3, Navigation, Plus, Search, Star, TrainFront, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import TransitNearbyDepartures from '@/components/transit/TransitNearbyDepartures';
import { useStopFavorites } from '@/components/transit/useStopFavorites';
import { fetchMetroClientList } from '@/lib/metroClient';
import { metroLinePath } from '@/lib/metroRoutes';
import { buildDurakSlug } from '@/lib/slugify';
import { metroCode, searchMetroStations, stopCaption, stopLabel } from '@/lib/transit/metro-favorites';
import { parseSavedTransitStop, type SavedTransitStop } from '@/lib/transit/saved-transit';
import { buildTransitPlannerDestinationUrl } from '@/lib/transit/share-url';
import type { IettStopSearchResult } from '@/services/iett-static';
import type { MetroLine, MetroStation } from '@/types/metro';

const modes = [
  { id: 'bus', label: 'Otobüs', Icon: BusFront },
  { id: 'metro', label: 'Metro', Icon: TrainFront },
] as const;
type Mode = typeof modes[number]['id'];
type StarButton = ReturnType<typeof useStopFavorites>['star'];
const action = 'inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-brand-soft-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue sm:text-sm';

async function searchBusStops(term: string, signal: AbortSignal) {
  const response = await fetch('/api/iett/durak?' + new URLSearchParams({ q: term }), { signal });
  if (!response.ok) throw new Error('Duraklar alınamadı.');
  const rows: IettStopSearchResult[] = await response.json();
  return rows.flatMap(row => {
    const stop = parseSavedTransitStop({ ...row, id: 'code:' + row.stopCode });
    return stop && stop.stopCode && /^\d{1,12}$/.test(stop.stopCode) ? [{ stop, district: row.district }] : [];
  });
}

function StopSearch({ mode, star }: { mode: Mode; star: StarButton }) {
  const [input, setInput] = useState('');
  const [term, setTerm] = useState('');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const metro = mode === 'metro';
  const label = metro ? 'İstasyon veya hat ara' : 'Durak adı veya kodu ara';
  const valid = input.trim().length >= 2;
  const searching = valid && term === input.trim();
  useEffect(() => {
    if (!valid) return;
    const timer = setTimeout(() => setTerm(input.trim()), 350);
    return () => clearTimeout(timer);
  }, [input, valid]);

  const busSearch = useQuery({
    queryKey: ['favorite-stop-search', term],
    queryFn: ({ signal }) => searchBusStops(term, signal),
    enabled: !metro && searching,
    retry: 1, staleTime: 60_000,
  });
  const stations = useQuery({
    queryKey: ['favorite-metro-stations'],
    queryFn: () => fetchMetroClientList<MetroStation>('stations'),
    enabled: metro && searching,
    retry: 1, staleTime: 15 * 60_000,
  });
  const query = metro ? stations : busSearch;
  const results = metro
    ? searchMetroStations(stations.data ?? [], term).map(stop => ({ stop, district: '' }))
    : busSearch.data ?? [];

  const preview = searching && results.find(({ stop }) => stop.id === previewId)?.stop;
  return (
    <div className="min-w-0">
      <form role="search" aria-label={label} onSubmit={event => { event.preventDefault(); if (valid) setTerm(input.trim()); }}
        className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white pl-3 focus-within:ring-2 focus-within:ring-brand-soft-blue">
        <Search aria-hidden className="size-4 shrink-0 text-gray-500" />
        <input aria-label={label} type="search" value={input} onChange={event => { setInput(event.target.value); setPreviewId(null); }}
          placeholder={label} maxLength={80} className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-500" />
        <button type="submit" disabled={!valid} className={action + ' min-w-12 disabled:text-gray-500'}>Ara</button>
      </form>
      <div role="status" className="text-sm text-gray-600">
        {valid && (!searching || query.isPending) ? <p className="pt-2">Aranıyor…</p>
          : searching && query.isError ? <p>Arama sonuçları alınamadı. <button onClick={() => void query.refetch()} className={action}>Tekrar dene</button></p>
          : searching && !results.length ? <p className="pt-2">{metro ? 'Metro istasyonu' : 'İETT durağı'} bulunamadı.</p>
          : null}
      </div>
      {preview && preview.stopCode ? (
        <div className="mt-2 rounded-xl border border-slate-100">
          <div className="flex flex-wrap items-center gap-1 px-2">
            <button type="button" className={action} onClick={() => setPreviewId(null)}>‹ Geri</button>
            <strong className="min-w-0 flex-1 text-xs wrap-break-word text-brand-dark-blue">{stopLabel(preview)}</strong>
            {star(preview)}
          </div>
          <TransitNearbyDepartures key={preview.id} exactStopCode={preview.stopCode} stopName={preview.name} showDirections />
        </div>
      ) : searching && results.length > 0 && (
        <ul aria-label="Favorilere ekle" className="mt-2 max-h-60 divide-y divide-slate-100 overflow-y-auto">
          {results.map(({ stop, district }) => (
            <li key={stop.id} className="flex items-center gap-1 py-1">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-brand-dark-blue">{stop.name}</p>
                <p className="text-xs text-gray-600">{stopCaption(stop)}{district && ' · ' + district}</p>
              </div>
              {stop.stopCode && (
                <button type="button" aria-label={stopLabel(stop) + ' yönlerini gör'}
                  className={action} onClick={() => setPreviewId(stop.id)}>Yön seç</button>
              )}
              {star(stop)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MetroHours({ code }: { code: string }) {
  const lines = useQuery({
    queryKey: ['favorite-metro-lines'],
    queryFn: () => fetchMetroClientList<MetroLine>('lines'),
    staleTime: 5 * 60_000, retry: 1,
  });
  const line = lines.data?.find(row => row.Name?.toUpperCase() === code);
  return (
    <div className="rounded-xl bg-blue-50/70 p-3 text-sm text-brand-dark-blue">
      <p className="flex items-center gap-2 font-semibold"><Clock3 aria-hidden className="size-4" />{code} hat saatleri</p>
      <p className="mt-1 text-xs text-gray-600">{line?.LongDescription}</p>
      {lines.isPending ? <p role="status">Saatler yükleniyor…</p>
        : !line || (!line.FirstTime && !line.LastTime) ? <p>Hat saatleri şu anda alınamıyor.</p>
        : <dl className="mt-2 flex gap-8 tabular-nums">
          {line.FirstTime && <div><dt className="text-xs">İlk sefer</dt><dd className="font-bold">{line.FirstTime}</dd></div>}
          {line.LastTime && <div><dt className="text-xs">Son sefer</dt><dd className="font-bold">{line.LastTime}</dd></div>}
        </dl>}
    </div>
  );
}

function LegacyBusBoard({ stop }: { stop: SavedTransitStop }) {
  const [open, setOpen] = useState(false);
  // Older favorites without an IETT code require an explicit lookup by coordinates.
  return open ? <TransitNearbyDepartures anchor={stop} favoriteStopId={stop.id} onClose={() => setOpen(false)} />
    : <button type="button" className={action} onClick={() => setOpen(true)}>Yaklaşan seferleri göster</button>;
}

export default function HomeFavoriteStops() {
  const [tab, setTab] = useState<Mode | null>(null);
  const [selected, setSelected] = useState<Partial<Record<Mode, string>>>({});
  const [adding, setAdding] = useState(false);
  // A guest opening live arrivals can keep viewing that stop after login without silently copying it.
  const [preview, setPreview] = useState<SavedTransitStop | null>(null);
  const favorites = useStopFavorites(true, () => setPreview(null), stop => {
    const mode = metroCode(stop.id) ? 'metro' : 'bus';
    setSelected(previous => ({ ...previous, [mode]: stop.id }));
    setTab(mode);
    setPreview(null);
    setAdding(false);
  });
  const { saved, ready, isAccount, star, error } = favorites;
  const lists = {
    bus: saved.stops.filter(stop => !metroCode(stop.id)),
    metro: saved.stops.filter(stop => metroCode(stop.id)),
  };
  const mode = tab ?? (lists.bus.length || !lists.metro.length ? 'bus' : 'metro');
  const stops = lists[mode];
  const guestStop = mode === 'bus' && isAccount && preview && !stops.some(stop => stop.id === preview.id) ? preview : null;
  const current = guestStop ?? stops.find(stop => stop.id === selected[mode]) ?? stops[0];
  const code = current && metroCode(current.id);
  const busCode = current && !code && /^(?:code:)?(\d{1,12})$/u.exec(current.stopCode || current.id)?.[1];
  const detail = code ? metroLinePath(code) : busCode ? '/otobus-duraklari/' + buildDurakSlug(current.name, busCode) : null;
  const showDetails = ready && current && !adding;

  return (
    <section id="favori-duraklar" aria-labelledby="home-favorites-title"
      className="scroll-mt-28 rounded-2xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="home-favorites-title" className="flex items-center gap-2 text-base font-bold text-brand-dark-blue sm:text-lg">
          <Star aria-hidden className="size-5 fill-amber-300 text-amber-600" /> Favori Duraklarım
        </h2>
        {current && <button type="button" className={action} onClick={() => setAdding(!adding)}>
          {adding ? <><X aria-hidden className="size-4" /> Vazgeç</> : <><Plus aria-hidden className="size-4" /> Ekle</>}
        </button>}
      </div>
      <div className="mt-2 grid min-w-0 items-start gap-3 md:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)]">
        <div className="grid min-w-0 gap-2">
          <div role="group" aria-label="Durak türü" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            {modes.map(({ id, label, Icon }) => (
              <button key={id} type="button" aria-pressed={mode === id}
                onClick={() => { setTab(id); setAdding(false); setPreview(null); }}
                className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold text-gray-600 aria-pressed:bg-white aria-pressed:text-brand-dark-blue aria-pressed:shadow-sm focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
                <Icon aria-hidden className="size-4" /> {label}
                {lists[id].length > 0 && <span className="rounded-full bg-blue-50 px-1.5 text-xs text-brand-soft-blue">{lists[id].length}</span>}
              </button>
            ))}
          </div>
          {showDetails && <div>
            <div className="flex items-center gap-1">
              {stops.length > 1 || (guestStop && stops.length > 0) ? (
                <select aria-label="Favori durak seç" className="min-h-11 min-w-0 flex-1 truncate rounded-lg border border-gray-200 bg-white px-2 text-sm font-semibold text-brand-dark-blue"
                  value={current.id} onChange={event => { setSelected({ ...selected, [mode]: event.target.value }); setPreview(null); }}>
                  {guestStop && <option value={guestStop.id}>{stopLabel(guestStop)}</option>}
                  {stops.map(stop => <option key={stop.id} value={stop.id}>{stopLabel(stop)}</option>)}
                </select>
              ) : <div className="min-w-0 flex-1 px-1">
                <h3 className="text-sm font-bold wrap-break-word text-brand-dark-blue">{current.name}</h3>
                <p className="text-xs text-gray-600">{stopCaption(current)}</p>
              </div>}
              {star(current)}
            </div>
            {guestStop && <p className="text-xs text-gray-600">Bu durak cihazında kayıtlı. Yıldızla hesabına ekleyebilirsin.</p>}
            <div className="flex flex-wrap items-center justify-between gap-1">
              <Link href={buildTransitPlannerDestinationUrl(current)} prefetch={false} className={action}>
                <Navigation aria-hidden className="size-4" /> Yol Tarifi
              </Link>
              {detail && <Link href={detail} prefetch={false} className={action}>
                {code ? 'Hat detayı' : 'Durak detayı'} <ChevronRight aria-hidden className="size-4" />
              </Link>}
            </div>
          </div>}
          {favorites.feedback}
        </div>
        {!ready ? !error && <p role="status" className="p-2 text-sm text-gray-600">Duraklar yükleniyor…</p>
          : !showDetails ? <StopSearch key={mode} mode={mode} star={star} />
          : code ? <MetroHours code={code} />
          : busCode ? <div className="min-w-0 rounded-xl border border-slate-100">
            <TransitNearbyDepartures key={current.id} exactStopCode={busCode} stopName={current.name} showDirections
              onLoginRequest={() => { setPreview(current); setTab('bus'); setSelected({ ...selected, bus: current.id }); }} />
          </div>
          : <LegacyBusBoard key={current.id} stop={current} />}
      </div>
    </section>
  );
}
