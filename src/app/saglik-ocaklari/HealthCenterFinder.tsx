'use client';

import { useQuery } from '@tanstack/react-query';
import { ExternalLink, LoaderCircle, LocateFixed, MapPin, Phone, Route, Search, Stethoscope } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { findCenters, initialFilters, options, toCenter, type CenterRow, type HealthCenter } from '@/lib/healthCenters';
import { placeRoute } from '@/lib/maps/road-url';
import type { Coordinate } from '@/lib/transit/contracts';
import { formatTransitDistance } from '@/lib/transit/distance';

const CenterMap = dynamic(() => import('@/components/maps/DirectoryMap'), {
  ssr: false,
  loading: () => <p role="status" className="grid h-full place-items-center text-sm text-gray-600">Harita yükleniyor…</p>,
});
const empty: HealthCenter[] = [];
async function loadCenters({ signal }: { signal: AbortSignal }) {
  const response = await fetch('/api/saglik-ocaklari', { signal });
  if (!response.ok) throw new Error('Merkezler yüklenemedi');
  const data: { centers: CenterRow[] } = await response.json();
  return data.centers.map(toCenter);
}
const pageSize = 12;
const control = 'min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-60';
const action = 'inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

export default function HealthCenterFinder() {
  const query = useQuery({ queryKey: ['health-centers'], queryFn: loadCenters, staleTime: 3600000, retry: 1 });
  const centers = query.data ?? empty;
  const [filters, setFilters] = useState(initialFilters);
  const [position, setPosition] = useState<Coordinate | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(pageSize);
  const [selected, setSelected] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  const cities = useMemo(() => options(centers, 'province'), [centers]);
  const districts = useMemo(() => options(centers.filter(s => s.province === filters.province), 'district'), [centers, filters.province]);
  const results = useMemo(() => findCenters(centers, filters, position), [centers, filters, position]);
  const points = useMemo(() => results.flatMap(({ center }) => center.point ? [center.point] : []), [results]);
  const active = selected ? results.find(r => r.center.id === selected) : undefined;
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
    <section aria-label="Sağlık ocağı arama" className="min-w-0 space-y-4">
      <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap gap-2">
          <label className="flex min-h-11 min-w-0 flex-[2_1_16rem] items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:outline-2 focus-within:outline-brand-soft-blue">
            <Search aria-hidden="true" className="size-4 shrink-0 text-gray-500" />
            <input type="search" aria-label="Merkez, ilçe veya adres ara" placeholder="Merkez, ilçe veya adres ara"
              value={filters.search} onChange={event => change({ search: event.target.value })} className="min-w-0 flex-1 text-sm text-gray-900 outline-none" />
          </label>
          <button type="button" disabled={locating} onClick={position ? () => { setPosition(null); change({}); } : locate}
            className={control + ' inline-flex grow items-center justify-center gap-2 font-semibold text-brand-dark-blue hover:bg-blue-50 sm:grow-0'}>
            {locating ? <LoaderCircle className="size-4 animate-spin" /> : <LocateFixed className="size-4" />}
            {locating ? 'Konum alınıyor…' : position ? 'Konumu kaldır' : 'Konumumu kullan'}
          </button>
        </div>
        <div className="grid grid-cols-2 items-center gap-2 md:grid-cols-3">
          <select aria-label="İl" className={control} value={filters.province} onChange={event => change({ province: event.target.value, district: '' })}>
            <option value="">Tüm iller</option>
            {cities.map(city => <option key={city}>{city}</option>)}
          </select>
          <select aria-label="İlçe" className={control} disabled={!filters.province} value={filters.district} onChange={event => change({ district: event.target.value })}>
            <option value="">Tüm ilçeler</option>
            {districts.map(d => <option key={d}>{d}</option>)}
          </select>
          <select aria-label="Konum bilgisi" className={control + ' col-span-2 md:col-span-1'} value={filters.location}
            onChange={event => change({ location: event.target.value })}>
            <option value="">Tüm kayıtlar</option>
            <option value="mapped">Haritada gösterilenler</option>
            <option value="official">Resmî koordinat</option>
            <option value="candidate">Harita eşleşmesi</option>
            <option value="approximate">Yaklaşık konum</option>
            <option value="missing">Konum bilgisi yok</option>
          </select>
        </div>
        {error && <p role="status" className="text-sm text-red-800">{error}</p>}
      </div>
      {query.isPending && <p role="status" className="py-12 text-center text-sm">Sağlık ocakları yükleniyor…</p>}
      {query.isError && !query.data && <p role="alert">Sağlık ocakları yüklenemedi. <button onClick={() => query.refetch()} className={action}>Tekrar dene</button></p>}
      {query.data && <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
        <p aria-live="polite">{results.length ? results.length.toLocaleString('tr-TR') + ' merkez · ' + points.length.toLocaleString('tr-TR') + ' haritada' : 'Aramana uygun merkez bulunamadı.'}
          {position && !!points.length && ' · Yakından uzağa'}</p>
        {Object.values(filters).some(Boolean) && <button type="button" className={action} onClick={() => change(initialFilters)}>Filtreleri temizle</button>}
      </div>}
      {!!points.length && <>
        <div ref={container} className="h-72 min-w-0 scroll-mt-24 sm:h-96">
          <CenterMap category="clinic" points={points} position={position} selected={active?.center.point} onSelect={setSelected} />
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-700">
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-teal-700" />Resmî konum ve yol tarifi</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-amber-700" />Konumu veya erişimi teyit edin</span>
        </div>
      </>}
      {results.length > 0 && !points.length && <p role="status" className="text-sm text-gray-600">
        Bu sonuçlar için harita konumu bulunmuyor. Kayıtları aşağıdaki listede inceleyebilirsin.
      </p>}
      {!!cards.length && <ul aria-label="Aile sağlığı merkezleri" className="grid gap-3 md:grid-cols-2">
        {cards.map(({ center: s, distance }) => (
          <li key={s.id} className={'min-w-0 rounded-xl border bg-white p-4 ' + (selected === s.id ? 'border-teal-600 ring-1 ring-teal-600' : 'border-gray-200')}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="flex min-w-0 items-start gap-2 text-sm font-bold text-brand-dark-blue">
                <Stethoscope aria-hidden="true" className="size-4 shrink-0 text-teal-700" /><span className="wrap-break-word">{s.name}</span>
              </h2>
              {distance !== null && <span className="text-xs text-gray-600">{formatTransitDistance(distance)} kuş uçuşu</span>}
            </div>
            <p className="mt-1 text-xs text-gray-600">{[s.district, s.province].filter(Boolean).join(' / ')}</p>
            {s.address && <p className="mt-2 text-sm wrap-break-word text-gray-800">{s.address}</p>}
            <p className={'mt-2 text-xs font-medium ' + (s.point?.canRoute ? 'text-teal-800' : 'text-amber-800')}>
              {s.kind}{s.warning && ' · ' + s.warning}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4">
              {s.point?.canRoute && <Link prefetch={false} className={action} href={placeRoute(s.point)} aria-label={s.name + ' için yol tarifi al'}>
                <Route className="size-4" />Yol Tarifi Al
              </Link>}
              {s.point && <button type="button" aria-pressed={s.id === selected} onClick={() => {
                setSelected(s.id);
                container.current?.scrollIntoView({ block: 'center' });
              }} className={action}><MapPin className="size-4 text-teal-700" />Haritada göster</button>}
              {s.phone && <a href={'tel:' + s.phone} className={action}><Phone className="size-4" />{s.phone}</a>}
              <a className={action} href={s.source} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" />Resmî kaynak</a>
            </div>
          </li>
        ))}
      </ul>}
      {shown < results.length && <button type="button" onClick={() => setShown(n => n + pageSize)} className={control + ' w-full font-semibold hover:bg-blue-50'}>Daha fazla göster</button>}
    </section>
  );
}
