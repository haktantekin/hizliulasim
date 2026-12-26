'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useWorkplaceDirectory } from './useDirectories';
import {
  Clock3,
  Coffee,
  Laptop,
  LibraryBig,
  List,
  LocateFixed,
  MapPin,
  Plug,
  Route,
  Search,
  Volume1,
  Wifi,
  X,
} from 'lucide-react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { placeRoute } from '@/lib/maps/road-url';
import type { Coordinate } from '@/lib/transit/contracts';
import { formatTransitDistance } from '@/lib/transit/distance';
import {
  cityAt,
  venueCities,
  type VenueCity,
  emptyFilters,
  findVenues,
  istanbulClock,
  openAt,
  prepareVenues,
  venueFeatures,
  venueKinds,
  type View,
  type VenueKind,
  type Feature,
  type Filters,
} from '@/lib/workplaces';

const PlaceMap = dynamic(() => import('./DirectoryMap'), {
  ssr: false,
  loading: () => (
    <p role="status" className="grid h-full place-items-center text-sm text-gray-600">
      Harita yükleniyor…
    </p>
  ),
});
const kindIcons = { cafe: Coffee, library: LibraryBig, coworking: Laptop };
const featureIcons = { wifi: Wifi, power: Plug, laptop: Laptop, quiet: Volume1 };
const featureKeys = Object.keys(venueFeatures) as Feature[];
const kindKeys = Object.keys(venueKinds) as VenueKind[];
const field =
  'min-h-11 min-w-0 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';
const chip = (active: boolean) =>
  'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-medium ' +
  (active
    ? 'border-brand-dark-blue bg-brand-dark-blue text-white'
    : 'border-slate-200 bg-white text-brand-dark-blue hover:bg-blue-50');
const pageSize = 12;

export default function WorkplaceFinder({ view, city, initialPosition, onCity }: {
  view: View;
  city: VenueCity;
  initialPosition: Coordinate | null;
  onCity: (city: VenueCity, position: Coordinate) => void;
}) {
  const query = useWorkplaceDirectory(city);
  const label = venueCities[city].label;
  const [filters, setFilters] = useState(emptyFilters);
  const [position, setPosition] = useState<Coordinate | null>(initialPosition);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [shown, setShown] = useState(pageSize);
  const [now, setNow] = useState(() => new Date());
  const request = useRef<AbortController | null>(null);
  const map = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => {
      clearInterval(timer);
      request.current?.abort();
    };
  }, []);
  const items = useMemo(() => prepareVenues(query.data?.items ?? [], view, city), [query.data, view, city]);
  const districts = useMemo(
    () => Array.from(new Set(items.map((p) => p.district))).sort((a, b) => a.localeCompare(b, 'tr')),
    [items],
  );
  const features = useMemo(
    () => featureKeys.filter((key) => filters.features.includes(key) || items.some((p) => p[key] === 'yes')),
    [items, filters.features],
  );
  const kinds = useMemo(() => kindKeys.filter((key) => items.some((p) => p.category === key)), [items]);
  const clock = istanbulClock(now);
  const filterTime = filters.open ? now : null;
  const rows = useMemo(
    () => findVenues(items, filters, position, filterTime),
    [items, filters, position, filterTime],
  );
  const points = useMemo(() => rows.map((row) => row.point), [rows]);
  const active = selected ? rows.find((row) => row.point.id === selected) : undefined;
  const cards = active
    ? [active, ...rows.filter((row) => row !== active)].slice(0, shown)
    : rows.slice(0, shown);
  const filtered = !!(
    filters.search ||
    filters.district ||
    filters.open ||
    filters.features.length ||
    filters.kind
  );
  function change(patch: Partial<Filters>) {
    setFilters((prev) => ({ ...prev, ...patch }));
    setShown(pageSize);
    setSelected(null);
  }
  function locate() {
    if (position) {
      setPosition(null);
      change({});
      return;
    }
    if (!navigator.geolocation) {
      setError('Konum alınamıyor. İlçe seçerek arama yapabilirsin.');
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLocating(true);
    setError('');
    requestCurrentPosition(
      navigator.geolocation,
      ({ coords }) => {
        const local = cityAt(coords.latitude, coords.longitude);
        if (local && local !== city) return onCity(local, [coords.latitude, coords.longitude]);
        setPosition([coords.latitude, coords.longitude]);
        setLocating(false);
        change({});
      },
      (err) => {
        setLocating(false);
        setError(
          err.code === 1
            ? 'Konum izni verilmedi. İlçe seçerek arama yapabilirsin.'
            : 'Konum alınamadı. Tekrar deneyebilirsin.',
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
      () => !controller.signal.aborted,
    );
  }
  if (!query.data)
    return query.isPending ? (
      <p role="status" className="grid min-h-64 place-items-center text-sm">
        {label} mekanları yükleniyor…
      </p>
    ) : (
      <div role="alert" className="my-4 space-y-3 rounded-xl border border-slate-200 p-4 text-sm">
        <p>{label} mekanları şu anda yüklenemiyor.</p>
        <button className={chip(false)} onClick={() => query.refetch()} disabled={query.isFetching}>
          {query.isFetching ? 'Yükleniyor…' : 'Tekrar dene'}
        </button>
      </div>
    );
  return (
    <section className="mb-5 min-w-0 space-y-4" aria-label={label + " mekan arama"}>
      <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
        <div className="grid grid-cols-2 gap-2 lg:flex">
          <label className="relative col-span-2 min-w-0 lg:flex-1">
            <Search className="absolute left-3 top-3.5 size-4 text-slate-500" aria-hidden="true" />
            <input
              type="search"
              aria-label="Mekan adı, ilçe veya adres ara"
              value={filters.search}
              onChange={(e) => change({ search: e.target.value })}
              placeholder="Mekan adı, ilçe veya adres ara"
              className={field + ' pl-9'}
            />
          </label>
          <select
            className={field + ' lg:max-w-48'}
            aria-label="İlçe"
            value={filters.district}
            onChange={(e) => change({ district: e.target.value })}
          >
            <option value="">Tüm ilçeler</option>
            {districts.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          {view === 'work' && (
            <select
              className={field + ' lg:max-w-56'}
              aria-label="Mekan türü"
              value={filters.kind}
              onChange={(e) => change({ kind: e.target.value as Filters['kind'] })}
            >
              <option value="">Tüm türler</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {venueKinds[k]}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={locate}
            disabled={locating}
            className={
              'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-dark-blue px-2 text-sm font-semibold text-white disabled:opacity-60 lg:px-4 ' +
              (view === 'work' ? 'col-span-2' : '')
            }
          >
            {position ? (
              <X className="size-4" aria-hidden="true" />
            ) : (
              <LocateFixed className="size-4 shrink-0" aria-hidden="true" />
            )}
            {locating ? 'Aranıyor…' : position ? 'Konumu kaldır' : 'Konumumu kullan'}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            aria-pressed={filters.open}
            className={chip(filters.open)}
            onClick={() => change({ open: !filters.open })}
          >
            <Clock3 className="size-4" aria-hidden="true" />
            Şu an açık
          </button>
          {features.map((key) => {
            const chosen = filters.features.includes(key);
            const Icon = featureIcons[key];
            return (
              <button
                key={key}
                aria-pressed={chosen}
                className={chip(chosen)}
                onClick={() =>
                  change({
                    features: chosen ? filters.features.filter((f) => f !== key) : [...filters.features, key],
                  })
                }
              >
                <Icon className="size-4" aria-hidden="true" />
                {venueFeatures[key]}
              </button>
            );
          })}
          {filtered && (
            <button
              className="min-h-10 px-1 text-sm font-semibold text-brand-soft-blue underline"
              onClick={() => change(emptyFilters)}
            >
              Temizle
            </button>
          )}
        </div>
        {view === 'work' && !kinds.includes('cafe') && (
          <p className="text-xs leading-5 text-gray-600">
            Kafeler, laptop kullanımına izin verdikleri doğrulanınca bu listeye eklenir.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 text-sm text-gray-600">
        <p role="status">
          <strong className="text-base text-gray-900">{rows.length.toLocaleString('tr-TR')} mekan</strong>
          {' · ' + label}{position && ' · Kuş uçuşu mesafeye göre'}
        </p>
        {rows.length > 0 && (
          <button
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-blue-50 px-3 font-semibold text-brand-dark-blue lg:hidden"
            onClick={() => {
              list.current?.focus({ preventScroll: true });
              list.current?.scrollIntoView({ block: 'start' });
            }}
          >
            <List className="size-4" aria-hidden="true" /> Listeye geç
          </button>
        )}
      </div>
      {!rows.length ? (
        <div className="rounded-xl bg-slate-50 p-6 text-sm text-gray-700">
          <p>{filtered ? 'Bu seçimlerle eşleşen mekan bulunamadı.' : 'Henüz listelenecek mekan yok.'}</p>
          {filtered && (
            <button onClick={() => change(emptyFilters)} className="mt-2 min-h-10 font-semibold underline">
              Tümünü göster
            </button>
          )}
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <div
            ref={map}
            tabIndex={-1}
            className="isolate h-72 scroll-mt-28 lg:sticky lg:top-24 lg:h-[min(68vh,680px)]"
          >
            <PlaceMap
              category={view}
              points={points}
              position={position}
              onSelect={setSelected}
              selected={active?.point}
            />
          </div>
          <div
            ref={list}
            tabIndex={-1}
            role="region"
            aria-label="Mekan listesi"
            className="min-w-0 scroll-mt-28 space-y-3"
          >
            {cards.map(({ point: p, distance }) => {
              const open = openAt(p.schedule, clock);
              const Icon = kindIcons[p.category];
              const confirmed = featureKeys.filter((k) => p[k] === 'yes');
              return (
                <article
                  key={p.id}
                  className={
                    'space-y-2 rounded-2xl border bg-white p-4 text-sm ' +
                    (selected === p.id
                      ? 'border-brand-soft-blue ring-1 ring-brand-soft-blue'
                      : 'border-slate-200')
                  }
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={
                        'grid size-10 shrink-0 place-items-center rounded-xl ' +
                        (p.category === 'cafe'
                          ? 'bg-amber-50 text-amber-800'
                          : p.category === 'library'
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'bg-teal-50 text-teal-700')
                      }
                    >
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words text-base font-bold leading-5 text-gray-900">{p.name}</h2>
                      <p className="mt-1 text-xs text-gray-600">
                        {p.district} · {p.kind}
                      </p>
                    </div>
                    {distance !== null && (
                      <span className="text-sm font-semibold text-brand-dark-blue">
                        {formatTransitDistance(distance)}
                      </span>
                    )}
                  </div>
                  {p.address && <p className="break-words text-gray-700">{p.address}</p>}
                  {p.hours && (
                    <p className="break-words text-xs leading-5 text-gray-600">
                      {open !== null && (
                        <strong className={open ? 'text-emerald-700' : 'text-gray-700'}>
                          {open ? 'Açık' : 'Kapalı'} ·{' '}
                        </strong>
                      )}
                      {p.hours}
                    </p>
                  )}
                  {!!confirmed.length && (
                    <div className="flex flex-wrap gap-1.5">
                      {confirmed.map((k) => (
                        <span
                          className="rounded-lg bg-blue-50 px-2 py-1 text-xs font-medium text-brand-dark-blue"
                          key={k}
                        >
                          {venueFeatures[k]}
                        </span>
                      ))}
                    </div>
                  )}
                  {p.note && <p className="break-words text-sm text-gray-700">{p.note}</p>}
                  {p.category === 'cafe' && p.laptop !== 'yes' && (
                    <p className="text-xs text-gray-600">
                      {p.laptop === 'no'
                        ? 'Laptop kullanımına izin verilmiyor.'
                        : 'Laptop kullanımı hakkında bilgi yok.'}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-x-5 border-t border-gray-100 pt-1">
                    <button
                      className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-brand-soft-blue hover:underline"
                      onClick={() => {
                        setSelected(p.id);
                        map.current?.focus({ preventScroll: true });
                        map.current?.scrollIntoView({ block: 'center' });
                      }}
                    >
                      <MapPin className="size-4" aria-hidden="true" />
                      Haritada gör
                    </button>
                    <Link
                      href={placeRoute(p)}
                      prefetch={false}
                      className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-brand-dark-blue hover:underline"
                    >
                      <Route className="size-4" aria-hidden="true" />
                      Yol Tarifi Al
                    </Link>
                  </div>
                </article>
              );
            })}
            {shown < rows.length && (
              <button className={field + ' font-semibold'} onClick={() => setShown((n) => n + pageSize)}>
                Daha fazla göster
              </button>
            )}
          </div>
        </div>
      )}
      <p className="text-xs text-gray-600">
        {query.data.source === 'backup' ? 'Yedek liste · ' : 'OpenStreetMap verisi · '}
        {new Date(query.data.updatedAt).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' })}
      </p>
    </section>
  );
}
