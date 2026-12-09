'use client';

import { ArrowLeftRight, Calculator, ChevronDown, Clock3, Footprints, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useReducer, useRef, useState, type FormEvent } from 'react';
import {
  fareCards, farePreferences, fareWalkingLimits, transitFarePath, transitFareTitle,
  type FareCard, type FarePreference, type FareVehicle, type FareWalking, type TransitFareResponse,
} from '@/lib/transit/fare-contract';
import { selectFareQuote } from '@/lib/transit/fare-quotes';
import { getFareRouteHighlights, rankFareRoutes } from '@/lib/transit/fare-ranking';
import { canonicalizeRouteCoordinates } from '@/lib/transit/route-search-area';
import { createPlannerState, getModePresentation, reducePlanner } from '@/lib/transit/presentation';
import TransitLocationField from './TransitLocationField';
import { useSavedTransit } from './useSavedTransit';
import { useTransitLocationLookup } from './useTransitLocationLookup';

const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const tariffDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });
const amount = (kurus: number) => money.format(kurus / 100);
const selectClass = 'block min-h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';
const extraVehicleLabels = { metrobus: 'Metrobüs', marmaray: 'Marmaray', other: 'Toplu taşıma' } as const;

function vehicleLabel(vehicle: FareVehicle) {
  return vehicle === 'metrobus' || vehicle === 'marmaray' || vehicle === 'other'
    ? extraVehicleLabels[vehicle] : getModePresentation(vehicle).label;
}

type SearchState = { key: string } & (
  { status: 'loading' } | { status: 'error'; message: string }
  | { status: 'ready'; result: TransitFareResponse }
);

function FareResults({ result, preference, walking, card, marmarayRefund, metrobusRefund }: {
  result: TransitFareResponse; preference: FarePreference; walking: FareWalking;
  card: FareCard; marmarayRefund: boolean; metrobusRefund: boolean;
}) {
  const headingId = useId();
  const walkingLimit = fareWalkingLimits[walking].minutes;
  const pricedRoutes = result.routes.map((route) => selectFareQuote(route, card, marmarayRefund, metrobusRefund));
  const routes = walkingLimit === null ? pricedRoutes : pricedRoutes.filter((route) => route.walkingMinutes <= walkingLimit);
  if (routes.length === 0) {
    return <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      {result.routes.length > 0 && walkingLimit !== null
        ? `Bulunan rotalar ${walkingLimit} dakika yürüme sınırını aşıyor. Daha uzun yürümeye izin veren bir seçenek seçin.`
        : 'Bu iki nokta arasında rota bulunamadı. Başlangıç veya varış noktasını değiştirerek tekrar deneyin.'}
    </p>;
  }
  const highlightsByRoute = getFareRouteHighlights(routes);

  return (
    <section aria-labelledby={headingId} className="grid gap-3">
      <div>
        <h3 id={headingId} className="text-lg font-bold text-brand-dark-blue">Rota alternatifleri</h3>
        <p role="status" className="text-sm text-gray-600">
          {routes.length} rota bulundu.
          {preference !== 'any' && ` ${farePreferences[preference]} tercihinize göre sıralandı.`}
          {!result.googleAvailable && ' Şu anda yalnızca Hızlı Ulaşım rota verisi kullanılabiliyor.'}
        </p>
        {result.tariff && <p className="text-xs text-gray-600">
          <a href={result.tariff.sourceUrl} className="underline">İBB İstanbulkart tarifesi</a> · {tariffDate.format(new Date(result.tariff.effectiveDate))}
          {result.tariff.fallback ? ' · Yedek tarife' : ` · Son kontrol ${tariffDate.format(new Date(result.tariff.checkedAt))}`}
        </p>}
      </div>
      {rankFareRoutes(routes, preference).map((route, index) => {
        const transfers = Math.max(0, route.rides.length - 1);
        const estimated = route.fares.some((fare) => fare.estimated);
        const highlights = highlightsByRoute.get(route);
        return (
          <details key={pricedRoutes.indexOf(route)} open={index === 0} className="group rounded-xl border border-gray-200 bg-white">
            <summary className="grid cursor-pointer list-none gap-2 rounded-xl px-3 py-3 focus-visible:outline-2 focus-visible:outline-brand-soft-blue [&::-webkit-details-marker]:hidden sm:px-4">
              <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <span className="min-w-0 break-words text-sm font-semibold text-brand-dark-blue">
                  {route.rides.length ? route.rides.map((ride) => vehicleLabel(ride.vehicle)).join(' → ') : 'Yürüyerek'}
                </span>
                <span className="flex items-center gap-2 font-bold text-brand-dark-blue tabular-nums">
                  {route.totalKurus === null ? 'Ücret eksik' : `${estimated ? 'Yaklaşık ' : ''}${amount(route.totalKurus)}`}
                  <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
                </span>
              </span>
              {highlights && <span className="flex flex-wrap gap-1.5">
                {highlights.map((highlight) => (
                  <span key={highlight} className="rounded-full bg-brand-light-blue px-2 py-0.5 text-xs font-semibold text-brand-dark-blue">
                    {farePreferences[highlight]}
                  </span>
                ))}
              </span>}
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                <span className="inline-flex items-center gap-1"><Clock3 aria-hidden="true" className="size-3.5" /> {route.durationMinutes} dk</span>
                <span className="inline-flex items-center gap-1"><Footprints aria-hidden="true" className="size-3.5" /> {route.walkingMinutes} dk yürüme</span>
                {route.rides.length > 0 && <span>{transfers ? `${transfers} aktarma` : 'Aktarmasız'}</span>}
              </span>
            </summary>
            <div className="border-t border-gray-100 px-3 py-3 sm:px-4">
              {route.rides.length > 0 && <ol className="divide-y divide-gray-100">
                {route.rides.map((ride, rideIndex) => {
                  const fare = route.fares[rideIndex];
                  const vehicle = vehicleLabel(ride.vehicle);
                  const refund = fare.marmaray ?? fare.metrobus;
                  return <li key={rideIndex} className="grid gap-1 py-2.5 first:pt-0">
                    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm font-semibold text-brand-dark-blue">
                      <span>{ride.line === vehicle ? vehicle : [vehicle, ride.line].filter(Boolean).join(' · ')}</span>
                      <span>{refund && 'Net ücret '}{fare.amountKurus === null ? '—' : amount(fare.amountKurus)}</span>
                    </div>
                    <p className="text-sm text-gray-700">{ride.board} → {ride.alight}</p>
                    {refund && <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700 tabular-nums">
                      <div className="flex gap-1"><dt>Turnikede çekilen</dt><dd className="font-semibold">{amount(refund.chargedKurus)}</dd></div>
                      <div className="flex gap-1"><dt>Çıkışta iade</dt><dd className="font-semibold">{refund.refundKurus === null ? '—' : amount(refund.refundKurus)}</dd></div>
                    </dl>}
                    {fare.note && <p className="text-xs text-gray-600">{fare.note}</p>}
                  </li>;
                })}
              </ol>}
              <p className="mt-1 text-xs text-gray-600">
                Rota ve süre verisi {route.source === 'google' ? <span translate="no" className="whitespace-nowrap font-semibold">Google Maps</span> : 'Hızlı Ulaşım'}
              </p>
            </div>
          </details>
        );
      })}
    </section>
  );
}

export default function TransitFareCalculator({ home = false }: { home?: boolean }) {
  const headingId = useId();
  const [{ origin, destination }, dispatch] = useReducer(reducePlanner, {}, createPlannerState);
  const [card, setCard] = useState<FareCard>('full');
  const [preference, setPreference] = useState<FarePreference>('any');
  const [walking, setWalking] = useState<FareWalking>('any');
  const [marmarayRefund, setMarmarayRefund] = useState(true);
  const [metrobusRefund, setMetrobusRefund] = useState(true);
  const [state, setState] = useState<SearchState | null>(null);
  const pending = useRef<AbortController | null>(null);
  const { saved } = useSavedTransit();
  useTransitLocationLookup('origin', origin.lookup, dispatch);
  useTransitLocationLookup('destination', destination.lookup, dispatch);
  useEffect(() => () => pending.current?.abort(), []);

  const from = origin.value && canonicalizeRouteCoordinates(origin.value.latitude, origin.value.longitude);
  const to = destination.value && canonicalizeRouteCoordinates(destination.value.latitude, destination.value.longitude);
  const samePoint = from && to && from[0] === to[0] && from[1] === to[1];
  const key = JSON.stringify([from, to]);
  const active = state?.key === key ? state : null;
  const loading = active?.status === 'loading';

  function swapButton(layout: string) {
    return (
      <button type="button" aria-label="Başlangıç ve varış noktalarını değiştir" title="Yer değiştir"
        disabled={!from || !to} onClick={() => dispatch({ type: 'swap-locations' })}
        className={`size-10 place-items-center rounded-xl border border-gray-200 bg-white text-brand-soft-blue hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-40 ${layout}`}
      ><ArrowLeftRight aria-hidden="true" className="size-4" /></button>
    );
  }

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!from || !to || samePoint || loading) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setState({ status: 'loading', key });
    try {
      const response = await fetch('/api/transit/fare', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          originLat: from[0], originLng: from[1], destinationLat: to[0], destinationLng: to[1],
          card, marmarayRefund, metrobusRefund, includeFareQuotes: true,
        }),
      });
      if (!response.ok) {
        const { error } = await response.json();
        throw new Error(typeof error === 'string' ? error : 'Ücret şu anda hesaplanamıyor.');
      }
      const result: TransitFareResponse = await response.json();
      if (!controller.signal.aborted) setState({ status: 'ready', key, result });
    } catch (error) {
      if (!controller.signal.aborted) setState({ status: 'error', key,
        message: error instanceof Error && error.name !== 'TypeError' ? error.message : 'Bağlantı kurulamadı. Tekrar deneyin.' });
    }
  }

  return (
    <section aria-labelledby={headingId} className="grid gap-4 rounded-2xl border border-blue-100 bg-blue-50/60 p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id={headingId} className="flex items-center gap-2 text-lg font-bold text-brand-dark-blue">
          <Calculator aria-hidden="true" className="size-5 shrink-0" />
          {home ? transitFareTitle : 'Yolculuğunuzu planlayın'}
        </h2>
        {home && <Link href={transitFarePath} prefetch={false} className="rounded px-1 text-sm font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue">Hesaplama sayfası</Link>}
      </div>
      <form aria-busy={loading} className="grid gap-3" onSubmit={calculate}>
        <div className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <TransitLocationField role="origin" label="Başlangıç" {...origin} allowCurrentLocation reserveStatusSpace savedLocations={saved} dispatch={dispatch} />
          {swapButton('hidden sm:mt-6 sm:grid')}
          <TransitLocationField role="destination" label="Varış" {...destination} allowCurrentLocation={false} reserveStatusSpace savedLocations={saved}
            sideAction={swapButton('grid sm:hidden')} className="sm:grid-cols-1" dispatch={dispatch} />
        </div>
        <div className="grid gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end">
          <label className="grid gap-1 text-sm font-semibold text-gray-800">
            Kart türü
            <select value={card} onChange={(event) => setCard(event.currentTarget.value as FareCard)} className={selectClass}>
              {Object.entries(fareCards).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold text-gray-800">
            Rota tercihi
            <select value={preference} onChange={(event) => setPreference(event.currentTarget.value as FarePreference)} className={selectClass}>
              {Object.entries(farePreferences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold text-gray-800">
            Yürüme tercihi
            <select value={walking} onChange={(event) => setWalking(event.currentTarget.value as FareWalking)} className={selectClass}>
              {Object.entries(fareWalkingLimits).map(([value, { label, minutes }]) => (
                <option key={value} value={value}>{minutes === null ? label : `${label} · en çok ${minutes} dk`}</option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={!from || !to || Boolean(samePoint) || loading}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-dark-blue px-4 text-sm font-bold text-white hover:bg-brand-soft-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:opacity-60">
            {loading && <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />}
            {loading ? 'Hesaplanıyor…' : 'Ücreti hesapla'}
          </button>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm text-gray-800">
            <input type="checkbox" checked={marmarayRefund} onChange={(event) => setMarmarayRefund(event.currentTarget.checked)}
              className="size-4 accent-brand-dark-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue" />
            Marmaray çıkış iadesini hesaba kat
          </label>
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm text-gray-800">
            <input type="checkbox" checked={metrobusRefund} onChange={(event) => setMetrobusRefund(event.currentTarget.checked)}
              className="size-4 accent-brand-dark-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue" />
            Metrobüs çıkış iadesini hesaba kat
          </label>
        </div>
        {samePoint && <p role="status" className="text-sm text-gray-700">Başlangıç ve varış için farklı noktalar seçin.</p>}
      </form>
      {home && <p className="text-xs text-gray-600">Kişiselleştirilmiş İstanbulkart tarifesi esas alınır.</p>}
      {active?.status === 'loading' && <p role="status" className="sr-only">Rotalar ve ücretler hesaplanıyor.</p>}
      {active?.status === 'error' && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{active.message}</p>}
      {active?.status === 'ready' && <FareResults result={active.result} preference={preference} walking={walking}
        card={card} marmarayRefund={marmarayRefund} metrobusRefund={metrobusRefund} />}
    </section>
  );
}
