'use client';

import { useEffect, useId, useState } from 'react';
import dynamic from 'next/dynamic';
import type { StopPageData } from './iett-page-data';
import type { IETTDurak } from '@/types/iett';
import { MapPin, Star } from 'lucide-react';
import Breadcrumb from '@/components/ui/Breadcrumb';
import StopPlannerLink from './StopPlannerLink';
import DurakHatlarClient from '@/components/bus/DurakHatlarClient';
import TransitNearbyDepartures from '@/components/transit/TransitNearbyDepartures';
import { useSavedTransit } from '@/components/transit/useSavedTransit';
import Link from 'next/link';
import IettDataFreshness from './IettDataFreshness';
import { parseIettFreshnessHeaders, type IettFreshness } from '@/lib/iett-static/presentation';
import { getFavoriteStopId, parseSavedTransitStop } from '@/lib/transit/saved-transit';

const DurakMap = dynamic(() => import('./DurakMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[250px] md:h-[300px] bg-gray-100 rounded-xl animate-pulse flex items-center justify-center">
      <MapPin className="w-8 h-8 text-gray-300" />
    </div>
  ),
});

interface Props {
  durakKodu: string;
  initialData?: StopPageData;
  heading?: string;
  summary?: React.ReactNode;
  children?: React.ReactNode;
}

type StopResult = { code: string } & (
  { kind: 'success'; durak: IETTDurak; freshness: IettFreshness | null }
  | { kind: 'not-found' | 'error' }
);

export default function DurakDetayClient({ durakKodu, initialData, heading, summary, children }: Props) {
  const [result, setResult] = useState<StopResult | null>(null);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const favoriteErrorId = useId();
  const current: StopResult | null = initialData
    ? { code: durakKodu, kind: 'success', durak: initialData.stop, freshness: initialData.freshness }
    : result?.code === durakKodu ? result : null;
  const durak = current?.kind === 'success' ? current.durak : null;
  const name = initialData?.name ?? durak?.SDURAKADI.replace(/\s+durağ[ıi]$/iu, '') ?? '';
  const favoriteStop = durak ? parseSavedTransitStop({
    id: getFavoriteStopId({ stopId: durakKodu, stopCode: durakKodu }),
    stopCode: durakKodu, name: durak.SDURAKADI, latitude: durak.YKOORDINATI, longitude: durak.XKOORDINATI,
  }) : null;
  const { saved, ready, isSaving, error: savedTransitError, retry, toggleStop } = useSavedTransit(Boolean(favoriteStop));
  const isFavorite = saved.stops.some(({ id }) => id === favoriteStop?.id);
  const updateFailed = favoriteError !== null && favoriteError === favoriteStop?.id;

  useEffect(() => {
    if (initialData) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ kod: durakKodu });
    void (async () => {
      try {
        const response = await fetch(`/api/iett/durak?${params}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          setResult({ code: durakKodu, kind: 'not-found' });
          return;
        }
        if (!response.ok) throw new Error('Durak bilgisi alınamadı.');
        const data: IETTDurak | null = await response.json();
        if (data?.SDPICARETNO !== durakKodu || typeof data.SDURAKADI !== 'string' || !data.SDURAKADI.trim()) {
          throw new Error('Geçersiz durak bilgisi.');
        }
        if (!controller.signal.aborted) {
          setResult({ code: durakKodu, kind: 'success', durak: data, freshness: parseIettFreshnessHeaders(response.headers) });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ code: durakKodu, kind: 'error' });
      }
    })();

    return () => controller.abort();
  }, [durakKodu, initialData]);

  if (!current) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="pb-4 mb-4 border-b border-gray-200">
          <div className="bg-gray-100 rounded h-6 w-64 mb-2" />
          <div className="bg-gray-100 rounded h-4 w-40" />
        </div>
        <div className="bg-gray-100 rounded-xl h-[250px] md:h-[300px]" />
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-gray-100 rounded-xl h-16" />
          ))}
        </div>
      </div>
    );
  }

  if (current.kind === 'error') {
    return (
      <div className="text-center py-16">
        <MapPin className="w-16 h-16 mx-auto mb-4 text-gray-300" />
        <h2 className="text-2xl font-bold text-gray-700 mb-2">Durak Bilgisi Alınamadı</h2>
        <p className="text-gray-500">
          Otobüs veri paketi yüklenemedi. Lütfen daha sonra tekrar deneyin.
        </p>
        <Link
          href="/otobus-hatlari"
          className="inline-block mt-6 px-6 py-3 bg-brand-soft-blue text-white rounded-lg hover:bg-brand-dark-blue transition-colors"
        >
          Otobüs Hatlarına Dön
        </Link>
      </div>
    );
  }

  if (!durak || current.kind !== 'success') {
    return (
      <div className="text-center py-16">
        <MapPin className="w-16 h-16 mx-auto mb-4 text-gray-300" />
        <h2 className="text-2xl font-bold text-gray-700 mb-2">Durak Bulunamadı</h2>
        <p className="text-gray-500">
          <span className="font-mono">{durakKodu}</span> kodlu durak bulunamadı.
        </p>
        <Link
          href="/otobus-hatlari"
          className="inline-block mt-6 px-6 py-3 bg-brand-soft-blue text-white rounded-lg hover:bg-brand-dark-blue transition-colors"
        >
          Otobüs Hatlarına Dön
        </Link>
      </div>
    );
  }

  const lines = children ?? <DurakHatlarClient durakKodu={durakKodu} durakAdi={name} initialData={initialData} />;
  const showDirectionFirst = initialData?.lines.length === 1;
  return (
    <>
      <div className="pb-4 mb-4 border-b border-gray-200">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="mb-1 text-lg font-bold wrap-break-word text-gray-900">
              {heading ?? `${name} Durağı (${durakKodu})${durak.ILCEADI ? ' – ' + durak.ILCEADI : ''}`}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-500">
              {durak.DURAKTIPI && <span>Tip: {durak.DURAKTIPI}</span>}
              {durak.ENGELLIKULLANIMI === 'E' && (
                <span className="text-green-600">♿ Engelli erişimi var</span>
              )}
            </div>
            <IettDataFreshness freshness={current.freshness} className="mt-2" />
          </div>
          {favoriteStop && (
            <button
              type="button"
              aria-label={`Favori durak ${favoriteStop.name} (${durakKodu})`}
              aria-pressed={isFavorite}
              aria-describedby={updateFailed ? favoriteErrorId : undefined}
              title={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              disabled={!ready || isSaving}
              onClick={async () => setFavoriteError(await toggleStop(favoriteStop) ? null : favoriteStop.id)}
              className="grid size-11 shrink-0 place-items-center rounded-xl border border-gray-200 text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50"
            >
              <Star aria-hidden="true" className={`size-5 ${isFavorite ? 'fill-amber-400 text-amber-700' : ''}`} />
            </button>
          )}
        </div>
        {summary}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <StopPlannerLink stop={durak} />
          {initialData && initialData.lines.length > 1 && (
            <a href="#durak-hatlari" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-4">
              Hatlara git
            </a>
          )}
        </div>
        {updateFailed && <p id={favoriteErrorId} role="alert" className="mt-2 text-sm text-red-800">Favori kaydı güncellenemedi. Tekrar deneyin.</p>}
        {favoriteStop && savedTransitError && (
          <p role="status" className="mt-2 text-sm text-red-800">
            {savedTransitError}{' '}
            <button type="button" onClick={retry} className="font-semibold underline underline-offset-2">Tekrar dene</button>
          </p>
        )}
      </div>

      <Breadcrumb
        className="mb-4"
        items={[
          { label: 'Otobüs Durakları', href: '/otobus-duraklari' },
          { label: durak.SDURAKADI },
        ]}
      />

      {showDirectionFirst && lines}
      <div data-stop-page className="mb-6 grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-2xl border border-gray-200 bg-white">
          <TransitNearbyDepartures exactStopCode={durakKodu} />
        </div>
        {durak.YKOORDINATI && durak.XKOORDINATI && (
          <DurakMap lat={durak.YKOORDINATI} lng={durak.XKOORDINATI} durakAdi={durak.SDURAKADI} />
        )}
      </div>

      {!showDirectionFirst && lines}
    </>
  );
}
