'use client';

import { useQuery } from '@tanstack/react-query';
import { Clock3, Cross, LocateFixed, MapPin, Phone, Route } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { homePharmacySectionId } from '@/lib/homeActionLinks';
import type { Coordinate } from '@/lib/transit/contracts';
import {
  dutyPharmacyFinderUrl, formatDutyPharmacyDistance, formatDutyPharmacyHours, nearestDutyPharmacies,
} from '@/lib/transit/duty-pharmacies';
import { dutyPharmaciesQueryKey, fetchDutyPharmacies } from '@/lib/transit/duty-pharmacies-client';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';
import { buildTransitPlannerDestinationUrl } from '@/lib/transit/share-url';

type LocationState =
  | { kind: 'idle' | 'locating' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; coordinates: Coordinate };

const actionClass = 'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-brand-dark-blue hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50 sm:px-3 sm:text-sm';
const linkClass = 'inline-flex min-h-11 w-fit max-w-full items-center gap-1.5 rounded-md text-sm font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

export default function HomeNearbyPharmacies() {
  const [state, setState] = useState<LocationState>({ kind: 'idle' });
  const activeRequest = useRef<AbortController | null>(null);
  const coordinates = state.kind === 'ready' ? state.coordinates : null;
  const pharmacyQuery = useQuery({
    queryKey: dutyPharmaciesQueryKey,
    queryFn: fetchDutyPharmacies,
    enabled: coordinates !== null,
    staleTime: 0,
    retry: false,
    networkMode: 'always',
    refetchInterval: coordinates ? 60_000 : false,
  });
  const loading = coordinates !== null && (pharmacyQuery.isPending || !pharmacyQuery.isFetchedAfterMount);
  const busy = state.kind === 'locating' || loading;
  const collection = coordinates && !loading && !pharmacyQuery.isError ? pharmacyQuery.data : undefined;
  const pharmacies = useMemo(() => collection && coordinates
    ? nearestDutyPharmacies(collection.pharmacies, coordinates)
    : [], [collection, coordinates]);
  const error = state.kind === 'error' ? state.message
    : coordinates && !loading && pharmacyQuery.isError ? 'Nöbetçi eczaneler şu anda alınamıyor. Tekrar deneyebilirsin.' : null;
  const headingId = `${homePharmacySectionId}-heading`;

  useEffect(() => () => activeRequest.current?.abort(), []);

  function requestCurrentLocation() {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;

    if (!navigator.geolocation) {
      setState({ kind: 'error', message: 'Konum bu tarayıcıda kullanılamıyor.' });
      return;
    }

    const { signal } = controller;
    setState({ kind: 'locating' });
    requestCurrentPosition(
      navigator.geolocation,
      ({ coords }) => setState({ kind: 'ready', coordinates: [coords.latitude, coords.longitude] }),
      (error) => {
        const message = error.code === 1
          ? 'Konum izni verilmedi.'
          : 'Konum alınamadı. Tekrar deneyebilirsin.';
        setState({ kind: 'error', message });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      () => !signal.aborted,
    );
  }

  return (
    <section id={homePharmacySectionId} tabIndex={-1} aria-labelledby={headingId}
      className="grid min-w-0 scroll-mt-24 gap-2.5 rounded-2xl border border-gray-200 bg-white p-3 focus-visible:outline-2 focus-visible:outline-brand-soft-blue sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id={headingId} className="flex min-w-0 items-center gap-2 text-base font-bold text-brand-dark-blue sm:text-lg">
          <Cross aria-hidden="true" className="size-5 shrink-0 text-red-700" /> Yakınımdaki Nöbetçi Eczaneler
        </h2>
        <button type="button" onClick={requestCurrentLocation} disabled={busy} className={actionClass}>
          <LocateFixed aria-hidden="true" className="size-4" /> Konumumu kullan
        </button>
      </div>

      {busy && (
        <p role="status" className="text-sm text-gray-700">
          {state.kind === 'locating' ? 'Konum alınıyor…' : 'Nöbetçi eczaneler yükleniyor…'}
        </p>
      )}
      {error && <p role="status" className="text-sm text-red-800">{error}</p>}
      {collection && (
        <>
          {collection.automaticStatus === 'unavailable' && (
            <p role="status" className="text-sm text-red-800">Otomatik eczane listesi geçici olarak alınamıyor.</p>
          )}
          {pharmacies.length > 0 ? (
            <ul aria-label="Yakındaki nöbetçi eczaneler" className="max-h-72 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded-xl border border-slate-200">
              {pharmacies.map(({ pharmacy, distance }) => {
                const { id, name, address, district, province, phone, opensAt, closesAt, latitude, longitude } = pharmacy;
                const hours = formatDutyPharmacyHours(opensAt, closesAt);
                return (
                  <li key={id} className="min-w-0 px-3 py-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                      <h3 className="min-w-0 text-sm font-semibold wrap-break-word text-brand-dark-blue">{name}</h3>
                      <span className="text-xs font-semibold text-gray-700">{formatDutyPharmacyDistance(distance)} kuş uçuşu</span>
                    </div>
                    <p className="text-sm wrap-break-word text-gray-700">{address} · {district}, {province}</p>
                    {(hours || phone) && (
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-700">
                        {hours && <span className="inline-flex items-center gap-1"><Clock3 aria-hidden="true" className="size-3 shrink-0" /> {hours}</span>}
                        {phone && <span className="inline-flex items-center gap-1"><Phone aria-hidden="true" className="size-3 shrink-0" /> {phone}</span>}
                      </div>
                    )}
                    {coordinatesInRouteSearchArea(latitude, longitude) && (
                      <Link href={buildTransitPlannerDestinationUrl({ name, latitude, longitude })} prefetch={false}
                        aria-label={`${name} için yol tarifi al`} className={linkClass}>
                        <Route aria-hidden="true" className="size-4 shrink-0" /> Yol Tarifi Al
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : collection.automaticStatus !== 'unavailable' && (
            <p role="status" className="text-sm text-gray-700">Yakınında nöbetçi eczane bulunamadı.</p>
          )}
        </>
      )}

      <Link href={dutyPharmacyFinderUrl} prefetch={false} className={linkClass}>
        <MapPin aria-hidden="true" className="size-4 shrink-0" /> Nöbetçi eczaneleri haritada gör
      </Link>
    </section>
  );
}
