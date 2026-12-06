'use client';

import { useQuery } from '@tanstack/react-query';
import { Clock3, Cross, LoaderCircle, LocateFixed, MapPin, Phone, Route, Search } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { slugify } from '@/lib/slugify';
import type { Coordinate } from '@/lib/transit/contracts';
import {
  formatDutyPharmacyDistance, formatDutyPharmacyHours, hasDutyPharmacyCoordinates, nearestDutyPharmacies, type DutyPharmacy,
} from '@/lib/transit/duty-pharmacies';
import { dutyPharmaciesQueryKey, fetchDutyPharmacies } from '@/lib/transit/duty-pharmacies-client';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';
import { buildTransitPlannerDestinationUrl } from '@/lib/transit/share-url';

const DutyPharmacyMap = dynamic(() => import('./DutyPharmacyMap'), {
  ssr: false,
  loading: () => <p role="status" className="grid h-full place-items-center text-sm text-gray-600">Harita yükleniyor…</p>,
});

const pageSize = 12;
const emptyPharmacies: DutyPharmacy[] = [];
const collator = new Intl.Collator('tr', { sensitivity: 'base' });
const actionClass = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50';
const cardActionClass = 'inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

type LocationState = { kind: 'idle' | 'locating' } | { kind: 'ready'; point: Coordinate } | { kind: 'error'; message: string };

function districtKey({ district, province }: DutyPharmacy) {
  return `${slugify(province)}:${slugify(district)}`;
}

export default function DutyPharmacyFinder() {
  const query = useQuery({
    queryKey: dutyPharmaciesQueryKey, queryFn: fetchDutyPharmacies,
    networkMode: 'always', retry: false, refetchInterval: 60_000,
  });
  const [search, setSearch] = useState('');
  const [district, setDistrict] = useState('');
  const [location, setLocation] = useState<LocationState>({ kind: 'idle' });
  const [shownCount, setShownCount] = useState(pageSize);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const mapContainer = useRef<HTMLDivElement>(null);
  const position = location.kind === 'ready' ? location.point : null;
  const pharmacies = query.isError ? emptyPharmacies : query.data?.pharmacies ?? emptyPharmacies;

  useEffect(() => () => activeRequest.current?.abort(), []);

  const districts = useMemo(() => {
    const labels = new Map(pharmacies.map((pharmacy) => [districtKey(pharmacy), `${pharmacy.district} / ${pharmacy.province}`]));
    return [...labels].sort((a, b) => collator.compare(a[1], b[1]));
  }, [pharmacies]);
  const activeDistrict = districts.some(([key]) => key === district) ? district : '';
  const results = useMemo(() => {
    const words = slugify(search).split('-').filter(Boolean);
    const matching = pharmacies.filter((pharmacy) => {
      if (activeDistrict && districtKey(pharmacy) !== activeDistrict) return false;
      if (!words.length) return true;
      const { name, province, district, address } = pharmacy;
      const text = slugify(`${name} ${province} ${district} ${address}`);
      return words.every((word) => text.includes(word));
    });
    if (position) return nearestDutyPharmacies(matching, position);
    return matching.sort((a, b) => collator.compare(a.name, b.name)).map((pharmacy) => ({ pharmacy, distance: null }));
  }, [activeDistrict, pharmacies, position, search]);
  const mapPharmacies = useMemo(() => results.map(({ pharmacy }) => pharmacy).filter(hasDutyPharmacyCoordinates), [results]);
  const selectedPharmacy = mapPharmacies.some(({ id }) => id === selectedId) ? selectedId : null;

  function resetSelection() {
    setShownCount(pageSize);
    setSelectedId(null);
  }

  function requestLocation() {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    if (!navigator.geolocation) {
      setLocation({ kind: 'error', message: 'Konum bu tarayıcıda kullanılamıyor. Eczane adı veya ilçe ile arayabilirsin.' });
      return;
    }
    setLocation({ kind: 'locating' });
    requestCurrentPosition(
      navigator.geolocation,
      ({ coords }) => {
        setLocation({ kind: 'ready', point: [coords.latitude, coords.longitude] });
        resetSelection();
      },
      (error) => {
        setLocation({ kind: 'error', message: error.code === 1
          ? 'Konum izni verilmedi. Eczane adı veya ilçe ile arayabilirsin.'
          : 'Konum alınamadı. Tekrar deneyebilir veya bir ilçe seçebilirsin.' });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      () => !controller.signal.aborted,
    );
  }

  function selectPin(id: string) {
    setSelectedId(id);
    const index = results.findIndex(({ pharmacy }) => pharmacy.id === id);
    if (index >= 0) setShownCount((count) => Math.max(count, Math.ceil((index + 1) / pageSize) * pageSize));
  }

  return (
    <section aria-label="Nöbetçi eczane bulucu" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
        <label className="flex min-h-11 min-w-0 flex-[2_1_16rem] items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:outline-2 focus-within:outline-brand-soft-blue">
          <Search aria-hidden="true" className="size-4 shrink-0 text-gray-500" />
          <span className="sr-only">Eczane, il veya ilçe ara</span>
          <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); resetSelection(); }}
            placeholder="Eczane, il veya ilçe ara" className="w-full min-w-0 bg-transparent py-2 text-sm text-gray-900 outline-none" />
        </label>
        <label className="min-w-0 flex-[1_1_11rem]">
          <span className="sr-only">İlçe</span>
          <select value={activeDistrict} onChange={(event) => { setDistrict(event.target.value); resetSelection(); }}
            className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
            <option value="">Tüm ilçeler</option>
            {districts.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <button type="button" onClick={requestLocation} disabled={location.kind === 'locating'} className={actionClass}>
          {location.kind === 'locating' ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <LocateFixed aria-hidden="true" className="size-4" />}
          {location.kind === 'locating' ? 'Konum alınıyor…' : 'Konumumu kullan'}
        </button>
        {position && (
          <button type="button" onClick={() => { setLocation({ kind: 'idle' }); resetSelection(); }} className={actionClass}>Tümünü göster</button>
        )}
        {location.kind === 'error' && <p role="status" className="w-full text-sm text-red-800">{location.message}</p>}
      </div>

      {query.isPending && <p role="status" className="py-12 text-center text-sm text-gray-600">Nöbetçi eczaneler yükleniyor…</p>}
      {query.isError && (
        <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
          <p>Nöbetçi eczane listesi şu anda alınamıyor.</p>
          <button type="button" onClick={() => void query.refetch()} className="min-h-11 font-semibold underline">Tekrar dene</button>
        </div>
      )}
      {!query.isError && query.data?.automaticStatus === 'unavailable' && (
        <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Otomatik eczane listesi geçici olarak alınamıyor.</p>
      )}
      {!query.isPending && !query.isError && results.length === 0 && query.data?.automaticStatus !== 'unavailable' && (
        <p role="status" className="rounded-xl border border-gray-200 p-4 text-sm text-gray-600">
          {position ? 'Yakınında bu aramaya uyan nöbetçi eczane bulunamadı.' : 'Aramaya uygun nöbetçi eczane bulunamadı.'}
        </p>
      )}

      {results.length > 0 && <p aria-live="polite" className="text-sm text-gray-600">{results.length} {position ? 'yakındaki nöbetçi eczane' : 'nöbetçi eczane'} bulundu</p>}
      {mapPharmacies.length > 0 && (
        <div ref={mapContainer} className="h-72 min-w-0 scroll-mt-24 sm:h-96">
          <DutyPharmacyMap pharmacies={mapPharmacies} position={position} selectedId={selectedPharmacy} onSelect={selectPin} />
        </div>
      )}

      {results.length > 0 && (
        <ul aria-label="Nöbetçi eczane listesi" className="grid gap-3 md:grid-cols-2">
          {results.slice(0, shownCount).map(({ pharmacy, distance }) => {
            const { id, name, address, district, province, phone, opensAt, closesAt } = pharmacy;
            const hours = formatDutyPharmacyHours(opensAt, closesAt);
            const mapped = hasDutyPharmacyCoordinates(pharmacy);
            const selected = selectedPharmacy === id;
            return (
              <li key={id} className={`min-w-0 rounded-xl border bg-white p-4 ${selected ? 'border-red-500 ring-1 ring-red-500' : 'border-gray-200'}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                  <h2 className="flex min-w-0 items-start gap-2 text-sm font-bold text-brand-dark-blue">
                    <Cross aria-hidden="true" className="size-4 shrink-0 text-red-700" /><span className="wrap-break-word">{name}</span>
                  </h2>
                  {distance !== null && <span className="text-xs text-gray-600">{formatDutyPharmacyDistance(distance)} kuş uçuşu</span>}
                </div>
                <p className="mt-1 text-xs text-gray-600">{district} / {province}</p>
                <p className="mt-2 text-sm wrap-break-word text-gray-800">{address}</p>
                {(phone || hours) && (
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700">
                    {phone && <span className="inline-flex items-center gap-1.5"><Phone aria-hidden="true" className="size-3.5" /> {phone}</span>}
                    {hours && <span className="inline-flex items-center gap-1.5"><Clock3 aria-hidden="true" className="size-3.5" /> {hours}</span>}
                  </div>
                )}
                {mapped && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4">
                    {coordinatesInRouteSearchArea(pharmacy.latitude, pharmacy.longitude) && (
                      <Link href={buildTransitPlannerDestinationUrl(pharmacy)} prefetch={false} aria-label={`${name} için yol tarifi al`} className={cardActionClass}>
                        <Route aria-hidden="true" className="size-4" /> Yol Tarifi Al
                      </Link>
                    )}
                    <button type="button" onClick={() => { selectPin(id); mapContainer.current?.scrollIntoView({ block: 'center' }); }}
                      aria-label={`${name} konumunu haritada göster`} aria-pressed={selected} className={cardActionClass}>
                      <MapPin aria-hidden="true" className="size-4 text-red-700" /> Haritada göster
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {results.length > shownCount && (
        <button type="button" onClick={() => setShownCount((count) => count + pageSize)} className={`${actionClass} w-full`}>Daha fazla göster</button>
      )}
    </section>
  );
}
