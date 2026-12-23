'use client';

import { useParking } from './useParking';
import IsparkFees from './IsparkFees';
import { Clock3, SquareParking, LoaderCircle, LocateFixed, MapPin, Route, Search } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { findParking, defaultParkingFilters, parkingOptions, type ParkingLot } from '@/lib/parking';
import { roadUrl } from '@/lib/maps/road-url';
import type { Coordinate } from '@/lib/transit/contracts';
import { formatTransitDistance } from '@/lib/transit/distance';

const DirectoryMap = dynamic(() => import('../maps/DirectoryMap'), {
  ssr: false,
  loading: () => <p role="status" className="grid h-full place-items-center text-sm text-gray-600">Harita yükleniyor…</p>,
});
const empty: ParkingLot[] = [];
const pageSize = 12;
const control = 'min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-60';
const action = 'inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

export default function ParkingFinder() {
  const query = useParking();
  const lots = query.data?.lots ?? empty;
  const [filters, setFilters] = useState(defaultParkingFilters);
  const [position, setPosition] = useState<Coordinate | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(pageSize);
  const [selected, setSelected] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  const cities = useMemo(() => parkingOptions(lots, 'province'), [lots]);
  const districts = useMemo(() => parkingOptions(lots.filter(s => s.province === filters.province), 'district'), [lots, filters.province]);
  const kinds = useMemo(() => parkingOptions(lots, 'kind'), [lots]);
  const results = useMemo(() => findParking(lots, filters, position), [lots, filters, position]);
  const points = useMemo(() => results.map(r => r.lot), [results]);
  const active = selected ? results.find(r => r.lot.id === selected) : undefined;
  const cards = active ? [active, ...results.slice(0, shown).filter(r => r !== active)].slice(0, shown) : results.slice(0, shown);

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
    <section aria-label="Otopark bulucu" className="min-w-0 space-y-4">
      <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap gap-2">
          <label className="flex min-h-11 min-w-0 flex-[2_1_16rem] items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:outline-2 focus-within:outline-brand-soft-blue">
            <Search aria-hidden="true" className="size-4 shrink-0 text-gray-500" />
            <input type="search" aria-label="Otopark, ilçe veya adres ara" placeholder="Otopark, ilçe veya adres ara"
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
          <select aria-label="Otopark türü" className={control} value={filters.kind} onChange={event => change({ kind: event.target.value })}>
            <option value="">Tüm türler</option>
            {kinds.map(k => <option key={k}>{k}</option>)}
          </select>
          <select aria-label="Ücret" className={control} value={filters.fee} onChange={event => change({ fee: event.target.value })}>
            <option value="">Tüm ücretler</option>
            <option>Ücretsiz</option>
            <option>Ücretli</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          {([['allDay','24 saat açık'], ['general','Genel kullanım'], ['ispark','Sadece İSPARK']] as const).map(([key,label]) => (
            <label key={key} className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-gray-800">
              <input type="checkbox" checked={filters[key]} onChange={event => change({ [key]: event.target.checked })} className="size-4 accent-brand-soft-blue" />
              {label}
            </label>
          ))}
        </div>
        {error && <p role="status" className="text-sm text-red-800">{error}</p>}
        <p className="text-xs text-gray-600">Ücret veya giriş koşulu belirtilmemişse bilgisi bulunmuyor. Filtreler yalnızca kayıtlı bilgilere göre çalışır.</p>
      </div>
      {query.data && !query.data.isparkAt && <p role="status" className="text-sm text-amber-800">İSPARK verileri şu anda alınamadı. Diğer otoparkları inceleyebilirsin.</p>}
      {query.isPending && <p role="status" className="py-12 text-center text-sm">Otoparklar yükleniyor…</p>}
      {query.isError && !query.data && <p role="alert">Otoparklar yüklenemedi. <button onClick={() => query.refetch()} className={action}>Tekrar dene</button></p>}
      {query.data && <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
        <p aria-live="polite">{results.length ? results.length.toLocaleString('tr-TR') + ' otopark bulundu' : 'Aramana uygun otopark bulunamadı.'}
          {position && !!results.length && ' · Yakından uzağa'}</p>
        {Object.values(filters).some(Boolean) && <button type="button" className={action} onClick={() => change(defaultParkingFilters)}>Filtreleri temizle</button>}
      </div>}
      {!!points.length && <div ref={container} className="h-72 min-w-0 scroll-mt-24 sm:h-96">
        <DirectoryMap category="parking" points={points} position={position} selected={active?.lot} onSelect={setSelected} />
      </div>}
      {!!cards.length && <ul aria-label="Otopark listesi" className="grid gap-3 md:grid-cols-2">
        {cards.map(({ lot: s, distance }) => (
          <li key={s.id} className={'min-w-0 rounded-xl border bg-white p-4 ' + (selected === s.id ? 'border-blue-500 ring-1 ring-blue-500' : 'border-gray-200')}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="flex min-w-0 items-start gap-2 text-sm font-bold text-brand-dark-blue">
                <SquareParking aria-hidden="true" className="size-4 shrink-0 text-blue-600" /><span className="wrap-break-word">{s.name}</span>
              </h2>
              {distance !== null && <span className="text-xs text-gray-600">{formatTransitDistance(distance)} kuş uçuşu</span>}
            </div>
            <p className="mt-1 text-xs text-gray-600">{s.operator && s.operator !== s.name && s.operator + ' · '}{s.district} / {s.province}</p>
            <p className="mt-2 text-sm wrap-break-word text-gray-800">{s.address || [s.latitude.toFixed(5), s.longitude.toFixed(5)].join(', ')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-700">
              {s.kind && <span className="rounded bg-slate-100 px-2 py-1">{s.kind}</span>}
              {s.fee && <span className={'rounded px-2 py-1 ' + (s.fee === 'Ücretsiz' ? 'bg-emerald-50 text-emerald-800' : 'bg-blue-50 text-brand-dark-blue')}>{s.fee}</span>}
              {s.access && <span>{s.access}</span>}
              {!!s.capacity && <span>{s.capacity} araçlık</span>}
              {s.hours && <span className="inline-flex items-center gap-1.5"><Clock3 className="size-3.5" />{s.hours === '24/7' ? '24 saat açık' : s.hours}</span>}
            </div>
            {s.parkId && query.data?.isparkAt && <p className="mt-2 text-xs text-gray-700">
              İSPARK · {new Date(query.data.isparkAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })} kaydında
              {!s.open ? ' kapalı' : s.available != null ? ' ' + s.available + ' boş yer' : ' açık'}
            </p>}
            <div className="mt-2 flex flex-wrap items-center gap-x-4">
              <Link prefetch={false} className={action} href={roadUrl(s.latitude, s.longitude, s.name, 'driving')} aria-label={s.name + ' için yol tarifi al'}>
                <Route className="size-4" />Yol Tarifi Al
              </Link>
              <button type="button" aria-pressed={s.id === selected} onClick={() => {
                setSelected(s.id);
                container.current?.scrollIntoView({ block: 'center' });
              }} className={action}><MapPin className="size-4 text-blue-600" />Haritada göster</button>
            </div>
            {s.parkId && <IsparkFees parkId={s.parkId} />}
          </li>
        ))}
      </ul>}
      {shown < results.length && <button type="button" onClick={() => setShown(n => n + pageSize)} className={control + ' w-full font-semibold hover:bg-blue-50'}>Daha fazla göster</button>}
      {query.data && <p className="text-xs text-gray-600">{query.data.backup ? 'Yedek otopark verisinin tarihi ' : 'OpenStreetMap veri tarihi '}
        {new Date(query.data.updatedAt).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' })}</p>}
    </section>
  );
}
