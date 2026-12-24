'use client';

import { useCargo } from '@/components/maps/useDirectories';
import { LoaderCircle, LocateFixed, MapPin, Route, Search, Package } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { findCargo, initialFilters, options, type Cargo } from '@/lib/cargo';
import { placeRoute } from '@/lib/maps/road-url';
import type { Coordinate } from '@/lib/transit/contracts';
import { formatTransitDistance } from '@/lib/transit/distance';

const CargoMap = dynamic(() => import('@/components/maps/DirectoryMap'), {
  ssr: false,
  loading: () => <p role="status" className="grid h-full place-items-center text-sm text-gray-600">Harita yükleniyor…</p>,
});
const empty: Cargo[] = [];
const pageSize = 12;
const control = 'min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-60';
const action = 'inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

export default function CargoFinder() {
  const query = useCargo();
  const cargo = query.data?.items ?? empty;
  const [filters, setFilters] = useState(initialFilters);
  const [position, setPosition] = useState<Coordinate | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(pageSize);
  const [selected, setSelected] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  const cities = useMemo(() => options(cargo, 'province'), [cargo]);
  const districts = useMemo(() => options(cargo.filter(s => s.province === filters.province), 'district'), [cargo, filters.province]);
  const operators = useMemo(() => options(cargo, 'operator'), [cargo]);
  const kinds = useMemo(() => options(cargo, 'kind'), [cargo]);
  const results = useMemo(() => findCargo(cargo, filters, position), [cargo, filters, position]);
  const points = useMemo(() => results.map(r => r.point), [results]);
  const active = selected ? results.find(r => r.point.id === selected) : undefined;
  const cards = active ? [active, ...results.filter(r => r !== active)].slice(0, shown) : results.slice(0, shown);

  function change(patch: Partial<typeof filters>) {
    setFilters(current => ({ ...current, ...patch }));
    setSelected(null);
    setShown(pageSize);
  }

  function locate() {
    if (!navigator.geolocation) {
      setError('Bu tarayıcıda konum alınamıyor. İl ve ilçe seçebilirsin.');
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setLocating(true);
    requestCurrentPosition(navigator.geolocation, ({ coords }) => {
      setPosition([coords.latitude, coords.longitude]);
      setLocating(false);
      change({});
    }, error => {
      setLocating(false);
      setError(error.code === 1 ? 'Konum izni verilmedi. İl ve ilçe seçebilirsin.' : 'Konum alınamadı. Tekrar deneyebilirsin.');
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }, () => !controller.signal.aborted);
  }

  return (
    <section aria-label="Kargo arama" className="min-w-0 space-y-4">
      <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap gap-2">
          <label className="flex min-h-11 min-w-0 flex-[2_1_16rem] items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:outline-2 focus-within:outline-brand-soft-blue">
            <Search aria-hidden="true" className="size-4 shrink-0 text-gray-500" />
            <input type="search" aria-label="Firma, şube, ilçe veya adres ara" placeholder="Firma, şube, ilçe veya adres ara"
              value={filters.search} onChange={event => change({ search: event.target.value })} className="min-w-0 flex-1 text-sm text-gray-900 outline-none" />
          </label>
          <button type="button" disabled={locating} onClick={position ? () => { setPosition(null); change({}); } : locate}
            className={control + ' inline-flex grow items-center justify-center gap-2 font-semibold text-brand-dark-blue hover:bg-blue-50 sm:grow-0'}>
            {locating ? <LoaderCircle className="size-4 animate-spin" /> : <LocateFixed className="size-4" />}
            {locating ? 'Konum alınıyor…' : position ? 'Konumu kaldır' : 'Konumumu kullan'}
          </button>
        </div>
        <div className="grid grid-cols-2 items-center gap-2 md:grid-cols-4">
          <select aria-label="İl" className={control} value={filters.province} onChange={event => change({ province: event.target.value, district: '' })}>
            <option value="">Tüm iller</option>
            {cities.map(city => <option key={city}>{city}</option>)}
          </select>
          <select aria-label="İlçe" className={control} disabled={!filters.province} value={filters.district} onChange={event => change({ district: event.target.value })}>
            <option value="">Tüm ilçeler</option>
            {districts.map(d => <option key={d}>{d}</option>)}
          </select>
          <select aria-label="Firma" className={control} value={filters.operator}
            onChange={event => change({ operator: event.target.value })}>
            <option value="">Tüm firmalar</option>
            {operators.map(b => <option key={b}>{b}</option>)}
          </select>
          <select aria-label="Nokta türü" className={control} value={filters.kind}
            onChange={event => change({ kind: event.target.value })}>
            <option value="">Tüm türler</option>
            {kinds.map(kind => <option key={kind}>{kind}</option>)}
          </select>
        </div>
        {error && <p role="status" className="text-sm text-red-800">{error}</p>}
      </div>
      {query.isPending && <p role="status" className="py-12 text-center text-sm">Kargo noktaları yükleniyor…</p>}
      {query.isError && !query.data && <p role="alert">Kargo noktaları yüklenemedi. <button onClick={() => query.refetch()} className={action}>Tekrar dene</button></p>}
      {query.data && <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
        <p aria-live="polite">{results.length ? results.length.toLocaleString('tr-TR') + ' konum' : 'Aramana uygun nokta bulunamadı.'}
          {position && !!points.length && ' · Yakından uzağa'}</p>
        {Object.values(filters).some(Boolean) && <button type="button" className={action} onClick={() => change(initialFilters)}>Filtreleri temizle</button>}
      </div>}
      {!!points.length && <div ref={container} className="h-72 min-w-0 scroll-mt-24 sm:h-96">
        <CargoMap category="cargo" points={points} position={position} selected={active?.point} onSelect={setSelected} />
      </div>}
      {!!cards.length && <ul aria-label="Kargo noktaları" className="grid gap-3 md:grid-cols-2">
        {cards.map(({ point: s, distance }) => (
          <li key={s.id} className={'min-w-0 rounded-xl border bg-white p-4 ' + (selected === s.id ? 'border-violet-600 ring-1 ring-violet-600' : 'border-gray-200')}>
            <p className="mb-2 text-xs font-semibold text-violet-800">{s.kind} · {s.operator}</p>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="flex min-w-0 items-start gap-2 text-sm font-bold text-brand-dark-blue">
                <Package aria-hidden="true" className="size-4 shrink-0 text-violet-700" /><span className="wrap-break-word">{s.name}</span>
              </h2>
              {distance !== null && <span className="text-xs text-gray-600">{formatTransitDistance(distance)} kuş uçuşu</span>}
            </div>
            <p className="mt-1 text-xs text-gray-600">{[s.district, s.province].filter(Boolean).join(' / ')}</p>
            {s.address && <p className="mt-2 text-sm wrap-break-word text-gray-800">{s.address}</p>}
            <p className="mt-2 text-xs text-slate-500">Kaynak · {s.sources.replaceAll(',', ', ')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4">
              <Link prefetch={false} className={action} href={placeRoute(s)} aria-label={s.name + ' için yol tarifi al'}>
                <Route className="size-4" />Yol Tarifi Al
              </Link>
              <button type="button" aria-pressed={s.id === selected} onClick={() => {
                setSelected(s.id);
                container.current?.scrollIntoView({ block: 'center' });
              }} className={action}><MapPin className="size-4 text-violet-700" />Haritada göster</button>
            </div>
          </li>
        ))}
      </ul>}
      {shown < results.length && <button type="button" onClick={() => setShown(n => n + pageSize)} className={control + ' w-full font-semibold hover:bg-blue-50'}>Daha fazla göster</button>}
      {query.data && <p className="text-xs text-gray-600">Veri tarihi{' '}
        {new Date(query.data.updatedAt).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' })}</p>}
    </section>
  );
}
