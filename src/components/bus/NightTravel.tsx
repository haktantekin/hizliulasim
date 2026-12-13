'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Moon, Search } from 'lucide-react';
import { emitTransitActivity } from '@/lib/activityEvent';
import { getIettDirectionLabel } from '@/lib/iett-route-variant-codes';
import { requestNightRoutes, TransitRouteError, type TransitRouteResponse } from '@/lib/transit/client';
import { afterLastDeparture, defaultNightDeparture, eveningDate, getNightInputError, oneAfterMidnight } from '@/lib/transit/night-time';
import { formatIstanbulPlannerTime, formatIstanbulTimeInput, getArrivalTimeInputBounds, parseIstanbulTimeInput } from '@/lib/transit/planner-time';
import type { IETTPlanlananSefer } from '@/types/iett';
import type { LineDirection } from './line-directions';
import { nightSchedule } from './night-schedule';

const TransitItinerary = dynamic(() => import('@/components/transit/TransitItinerary'));
const inputStyle = 'mt-1 block min-h-11 w-full min-w-0 max-w-full truncate rounded-lg border border-slate-300 bg-white px-2 text-sm font-medium text-gray-900 focus:border-brand-soft-blue';
const smallButton = 'min-h-10 text-left text-sm font-semibold text-brand-dark-blue underline decoration-blue-300 underline-offset-4';
const display = (ms: number | null) => ms === null ? 'Doğrulanamadı' : formatIstanbulPlannerTime(new Date(ms).toISOString());
type Props = {
  code: string;
  routes: LineDirection[];
  schedules: IETTPlanlananSefer[];
  initialDirection?: string;
  initialStop?: string;
};

function Results({ data, code }: { data: TransitRouteResponse; code: string }) {
  return (
    <div className="mt-4 grid min-w-0 gap-3">
      {data.metadata.usedFallback && <p className="text-sm text-amber-900">Rotalar önceki doğrulanmış veri paketiyle hesaplandı.</p>}
      {data.itineraries.map((item, i) => {
        // Five-decimal coordinate rounding can create a one-metre walk at the very same stop.
        const steps = item.steps.filter(step => step.kind === 'ride' || step.distanceMeters > 1);
        const walking = steps.reduce((sum, s) => sum + (s.kind === 'walk' ? s.durationMinutes : 0), 0);
        const rides = steps.filter(step => step.kind === 'ride');
        const first = rides[0];
        const lines = rides.map(step => step.lineCode).join(' → ');
        const morning = first.departureTime >= '05:00' && first.departureTime < '18:00';
        return (
          <article key={i} className="min-w-0 rounded-xl border border-blue-100 bg-white p-3">
            <p className="text-xs font-semibold text-brand-soft-blue">
              {morning ? 'Sabah seferi' : first.lineCode === code ? 'Aynı hattan biniş' : 'Alternatif güzergâh'}
              {' · '}{item.transferCount ? '1 aktarma' : 'Aktarmasız'}
            </p>
            <h4 className="mt-1 text-base font-bold text-brand-dark-blue">{first.departureTime} · {lines}</h4>
            <p className="mb-2 text-sm text-slate-700">
              Varış {formatIstanbulPlannerTime(item.arrivalAt!)} · {item.durationMinutes} dk
              {walking > 0 && ' · ' + walking + ' dk yürüyüş'}
            </p>
            <p className="mb-2 text-sm text-slate-700">
              {rides.map((ride, j) => ride.headsign && (
                <span className="block" key={j}>{ride.lineCode} · {ride.headsign} yönü</span>
              ))}
            </p>
            <TransitItinerary itinerary={{ ...item, steps, walkingMinutes: walking }} compact showStopDetails
              selectedStep={null} providerCoverage={data.metadata.providerCoverage} />
            {rides.length > 1 && <p className="mt-2 text-xs text-amber-900">Gecikme olursa aktarmayı kaçırabilirsiniz. İkinci aracın kalkışını kontrol edin.</p>}
          </article>
        );
      })}
    </div>
  );
}

function NightForm({ route, code, schedules, initialStop, now }: Pick<Props, 'code' | 'schedules' | 'initialStop'> & {
  route: LineDirection; now: number;
}) {
  const { stops, terminal, direction } = route;
  const [from, setFrom] = useState(() => Math.max(0, stops.slice(0, -1).findIndex(s => s.DURAKKODU === initialStop)));
  const [to, setTo] = useState(stops.length - 1);
  const [chosen, setChosen] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TransitRouteResponse>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const date = eveningDate(parseIstanbulTimeInput(chosen ?? '') ?? now);
  const schedule = useMemo(() => nightSchedule(code, direction, schedules, date, terminal),
    [code, direction, schedules, date, terminal]);
  const { last, night, next } = schedule;
  const after = afterLastDeparture(last, now);
  const one = oneAfterMidnight(date);
  const suggested = defaultNightDeparture(now, last);
  const value = chosen ?? formatIstanbulTimeInput(suggested);
  const departure = parseIstanbulTimeInput(value);
  const timeError = getNightInputError(departure, now);
  const start = stops[from];
  const end = stops[to];
  const sameStop = start.DURAKKODU === end.DURAKKODU ||
    (start.XKOORDINATI === end.XKOORDINATI && start.YKOORDINATI === end.YKOORDINATI);

  function clear() {
    request.current?.abort();
    setPending(false);
    setResult(undefined);
    setError('');
  }
  function changeTime(input: string) {
    clear();
    setChosen(input);
  }
  async function search() {
    if (pending || sameStop || departure === undefined || timeError) return;
    clear();
    const problem = getNightInputError(departure, Date.now());
    if (problem) { setError(problem); return; }
    const controller = new AbortController();
    request.current = controller;
    setChosen(value);
    setPending(true);
    emitTransitActivity('route_search');
    try {
      const data = await requestNightRoutes({
        origin: [start.YKOORDINATI, start.XKOORDINATI], destination: [end.YKOORDINATI, end.XKOORDINATI],
        departureAt: new Date(departure),
      }, controller.signal);
      if (!controller.signal.aborted) {
        setResult(data);
        emitTransitActivity('route_result');
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      const reason = e instanceof TransitRouteError ? e.code : 'DATA_UNAVAILABLE';
      setError(reason === 'NO_ROUTE'
        ? 'Bu saatte 150 dakika içinde varan uygun bir bağlantı bulunamadı. Başka bir durak veya saat deneyin.'
        : reason === 'INVALID_REQUEST' ? 'Tarih, saat ve durak seçimini kontrol edin.'
        : reason === 'ROUTE_TIMEOUT' ? 'Arama zaman aşımına uğradı. Tekrar deneyin.'
        : 'Bu tarih için tarife verisine ulaşılamadı. Daha sonra tekrar deneyin.');
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <div className="min-w-0">
      <div className="my-3 rounded-xl bg-white p-3 text-sm text-slate-700">
        <p className="text-xs font-medium">{code} · {stops[0].DURAKADI} kalkışları · {terminal} yönü</p>
        <dl className="mt-2 grid gap-2 tabular-nums sm:grid-cols-3">
          <div className="flex flex-wrap justify-between gap-1 sm:block">
            <dt>Son kalkış</dt><dd className="font-bold text-brand-dark-blue">{display(last)}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-1 sm:block">
            <dt>00.00 – 04.59</dt><dd className="font-bold text-brand-dark-blue">{night.length ? night.length + ' kalkış' : 'Kayıt yok'}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-1 sm:block">
            <dt>05.00’ten itibaren ilk</dt><dd className="font-bold text-brand-dark-blue">{display(next)}</dd>
          </div>
        </dl>
        {night.length > 0 && (
          <details className="mt-1">
            <summary className="cursor-pointer py-2 font-semibold text-brand-dark-blue">Gece kalkış saatleri</summary>
            <p className="leading-6 tabular-nums">{night.map(n => formatIstanbulTimeInput(n).slice(11)).join(' · ')}</p>
          </details>
        )}
        <p className="mt-2 text-xs leading-5">İlk durak için standart haftalık tarife. Ara durak geçişleri ve özel gün saatleri değişebilir.</p>
      </div>
      <div className="grid gap-3 text-xs font-medium text-slate-700 sm:grid-cols-2">
        <label className="min-w-0">Gece biniş durağı
          <select className={inputStyle} value={from} onChange={e => {
            clear();
            const pos = Number(e.target.value);
            setFrom(pos);
            if (pos >= to) setTo(pos + 1);
          }}>
            {stops.slice(0, -1).map((s, i) => <option key={i} value={i}>{i + 1}. {s.DURAKADI} ({s.DURAKKODU})</option>)}
          </select>
        </label>
        <label className="min-w-0">Gece iniş durağı
          <select className={inputStyle} value={to} onChange={e => { clear(); setTo(Number(e.target.value)); }}>
            {stops.map((s, i) => i > from && <option key={i} value={i}>{i + 1}. {s.DURAKADI} ({s.DURAKKODU})</option>)}
          </select>
        </label>
        <label className="min-w-0">Yola çıkış · İstanbul saati
          <input type="datetime-local" className={inputStyle} value={value} {...getArrivalTimeInputBounds(now)}
            onChange={e => changeTime(e.target.value)} />
        </label>
        <button type="button" onClick={search} disabled={pending || sameStop || Boolean(timeError)}
          className="flex min-h-11 items-center justify-center gap-2 self-end rounded-lg bg-brand-dark-blue px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
          <Search aria-hidden className="size-4" />{pending ? 'Tarife taranıyor…' : 'Gece rotası bul'}
        </button>
      </div>
      <div className="flex flex-wrap gap-x-5">
        {after !== undefined && departure !== after && <button type="button" className={smallButton}
          onClick={() => changeTime(formatIstanbulTimeInput(after))}>Son kalkıştan 1 dk sonra</button>}
        {departure !== one && after !== one && !getNightInputError(one, now) && <button type="button" className={smallButton}
          onClick={() => changeTime(formatIstanbulTimeInput(one))}>Gece 01.00’i seç</button>}
        {chosen !== undefined && departure !== suggested && suggested !== after && suggested !== one && <button type="button" className={smallButton}
          onClick={() => { clear(); setChosen(undefined); }}>Önerilen saate dön</button>}
      </div>
      <div role="status" className="text-sm font-medium text-amber-900">
        {sameStop ? 'Farklı bir iniş durağı seçin.' : timeError || error ||
          (pending ? 'Planlanan seferler kontrol ediliyor.' : result ? result.itineraries.length + ' rota bulundu.' : '')}
      </div>
      {result && <Results data={result} code={code} />}
      <p className="mt-3 text-xs leading-5 text-slate-600">
        18.00 – 04.59 arasında yola çıkış. Her iki uçta 350 m içindeki yakın duraklar, aynı durakta en fazla bir aktarma
        ve 150 dakika içinde varış aranır. Yürüyüşler tahminidir. Seferler planlıdır.{' '}
        <Link href="/ulasim-durumu" prefetch={false} className="font-semibold text-brand-dark-blue underline">İptal ve değişiklikleri kontrol edin</Link>.
      </p>
    </div>
  );
}

export default function NightTravel({ code, routes, schedules, initialDirection, initialStop }: Props) {
  const [direction, setDirection] = useState(initialDirection);
  const route = routes.find(r => r.direction === direction) ?? routes[0];
  const [now, setNow] = useState<number>();
  // Don't cache an Istanbul date in the ISR page. Keep an open tab usable across midnight.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = requestAnimationFrame(tick);
    const timer = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      cancelAnimationFrame(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  if (!route) return null;
  return (
    <section id="night-travel" aria-labelledby="night-title" className="min-w-0 scroll-mt-24 rounded-2xl border border-blue-100 bg-blue-50/60 p-4">
      <h3 id="night-title" className="flex items-center gap-2 text-lg font-bold text-brand-dark-blue">
        <Moon className="size-5 shrink-0" aria-hidden /> Son sefer ve gece ulaşımı
      </h3>
      <p className="mb-3 mt-1 text-sm text-slate-700">Son seferi kaçırdıysanız iki durak arasında çalışan diğer hatları ve aktarmaları arayın.</p>
      <label className="block min-w-0 text-xs font-medium text-slate-700">Gece yolculuğu yönü
        <select className={inputStyle} value={route.direction} onChange={e => setDirection(e.target.value)}>
          {routes.map(r => <option key={r.direction} value={r.direction}>{getIettDirectionLabel(r.direction)} · {r.terminal}</option>)}
        </select>
      </label>
      {now !== undefined && <NightForm key={route.direction} route={route} code={code} schedules={schedules} initialStop={initialStop} now={now} />}
    </section>
  );
}
