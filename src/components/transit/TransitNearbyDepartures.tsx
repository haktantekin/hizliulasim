'use client';

import { BusFront, LoaderCircle, LockKeyhole, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BROKEN_DURAK_SLUGS } from '@/broken-redirects';
import AuthModal from '@/components/ui/AuthModal';
import { buildDurakSlug } from '@/lib/slugify';
import type { NearbyCancellation, NearbyDeparture, NearbyDeparturesStop, NearbyLiveArrival, NearbyLiveStop } from '@/lib/transit/nearby-departures-contract';
import { availableDirections, boardForDirection, matchingDepartures } from '@/lib/transit/stop-directions';
import { keepGuestDirection, useStopDirection } from './useStopDirection';
import { readDepartureBoard } from '@/lib/transit/read-departure-board';
import { getFavoriteStopId } from '@/lib/transit/saved-transit';
import { useStopFavorites } from './useStopFavorites';
import { useAppSelector } from '@/store/hooks';

interface NearbyProps {
  anchor: { latitude: number; longitude: number; name: string };
  compact?: boolean;
  favoriteStopId?: string;
  onFavoriteRemoved?: () => void;
  onClose: () => void;
  exactStopCode?: never;
}

type TransitNearbyDeparturesProps = NearbyProps | { exactStopCode: string; stopName?: string; showDirections?: boolean; bus?: { lineCode: string; direction: string }; onLoginRequest?: () => void };

type RequestResult = { key: string } & (
  { kind: 'success'; stops: NearbyDeparturesStop[]; pending: boolean; receivedAt: number; refreshFailed?: boolean }
  | { kind: 'outside' | 'error' }
);

type LiveRequestResult = { key: string } & (
  { kind: 'success'; stops: Map<string, NearbyLiveStop> }
  | { kind: 'unauthorized' | 'error' }
);

const boardRefreshMs = 60_000;
const liveRefreshMs = 60_000;
const liveFreshnessMs = 90_000;
const stopCodePattern = /^\d{1,12}$/u;

const istanbulTime = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul',
});
const istanbulNoticeDate = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul',
});
const meters = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const kilometers = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

const iconButton = 'grid size-11 shrink-0 place-items-center rounded-lg text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

function isDeparture(departure: Partial<NearbyDeparture> | null): departure is NearbyDeparture {
  return typeof departure?.lineCode === 'string' && typeof departure.direction === 'string'
    && (departure.plannedOrigin === undefined || (typeof departure.plannedOrigin?.name === 'string'
      && typeof departure.plannedOrigin.departureAt === 'string' && Number.isFinite(Date.parse(departure.plannedOrigin.departureAt))))
    && typeof departure.departureAt === 'string' && Number.isFinite(Date.parse(departure.departureAt))
    && (departure.source === 'scheduled' || departure.source === 'live');
}

function isCancellation(notice: Partial<NearbyCancellation> | null): notice is NearbyCancellation {
  return typeof notice?.lineCode === 'string' && typeof notice.origin === 'string'
    && typeof notice.scheduledAt === 'string' && Number.isFinite(Date.parse(notice.scheduledAt))
    && typeof notice.message === 'string' && (notice.sourceUrl === null || typeof notice.sourceUrl === 'string');
}

function isLiveArrival(arrival: Partial<NearbyLiveArrival> | null): arrival is NearbyLiveArrival {
  return typeof arrival?.lineCode === 'string' && typeof arrival.direction === 'string'
    && typeof arrival.estimatedAt === 'string' && Number.isFinite(Date.parse(arrival.estimatedAt));
}

function isLiveStop(update: unknown): update is NearbyLiveStop {
  if (!update || typeof update !== 'object' || !('stopCode' in update) || typeof update.stopCode !== 'string' || !('status' in update)) return false;
  return update.status === 'unavailable' || (update.status === 'available'
    && 'updatedAt' in update && typeof update.updatedAt === 'string' && Number.isFinite(Date.parse(update.updatedAt))
    && 'arrivals' in update && Array.isArray(update.arrivals) && update.arrivals.every(isLiveArrival));
}

function isDepartureStop(stop: Partial<NearbyDeparturesStop> | null): stop is NearbyDeparturesStop {
  return typeof stop?.stopId === 'string' && typeof stop.name === 'string'
    && (stop.stopCode === null || typeof stop.stopCode === 'string')
    && Number.isFinite(stop.distanceMeters)
    && Array.isArray(stop.coordinate) && stop.coordinate.length === 2 && stop.coordinate.every(Number.isFinite)
    && Array.isArray(stop.departures) && stop.departures.every(isDeparture);
}

function readStops(data: unknown, exactStopCode?: string) {
  if (!data || typeof data !== 'object' || !('stops' in data) || !Array.isArray(data.stops)
    || !data.stops.every(isDepartureStop)
    || (exactStopCode && data.stops.some(stop => stop.stopCode !== exactStopCode))) {
    throw new Error('Geçersiz sefer bilgisi.');
  }
  return data.stops;
}

function DepartureRows({ stop, now, compact = false }: { stop: NearbyDeparturesStop; now: number; compact?: boolean }) {
  const upcoming = stop.departures.filter(({ departureAt, source }) => source === 'scheduled' && Date.parse(departureAt) >= now)
    .slice(0, compact ? 2 : undefined);

  if (!upcoming.length) {
    if (stop.incompleteSchedule) return <p className="px-3 py-2 text-sm text-gray-600">Bu aralık için planlı sefer doğrulanamadı. Tekrar deneyebilirsin.</p>;
    return <p className="px-3 py-2 text-sm text-gray-600">Önümüzdeki 90 dakika için planlı sefer bulunamadı.</p>;
  }

  return (
    <ul className="divide-y divide-gray-100 px-3" aria-label={`${stop.name} planlı seferleri`}>
      {upcoming.map(({ lineCode, direction, departureAt, plannedOrigin, cancelled }) => {
        const departure = new Date(departureAt);
        const minutes = Math.ceil((departure.getTime() - now) / 60_000);
        return (
          <li key={`${lineCode}-${direction}-${departureAt}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 py-2">
            <strong className="rounded-md bg-brand-light-blue/40 px-1.5 py-0.5 text-xs text-brand-dark-blue">{lineCode}</strong>
            <span className="text-sm leading-snug text-gray-800 wrap-break-word">
              <span className="sr-only">Yön </span>{direction}
              {plannedOrigin && <span className="block text-xs text-gray-600">
                {plannedOrigin.name} kalkışı {istanbulTime.format(new Date(plannedOrigin.departureAt))}
              </span>}
            </span>
            <div className="grid justify-items-end gap-0.5 whitespace-nowrap tabular-nums">
              <time dateTime={departureAt} className={`text-sm leading-tight font-bold ${cancelled === true ? 'text-gray-500 line-through' : 'text-brand-dark-blue'}`}>{plannedOrigin && '≈ '}{istanbulTime.format(departure)}</time>
              <span className="flex items-center gap-1 text-[11px] leading-tight text-gray-600">
                {cancelled === true ? (
                  <span className="rounded bg-red-50 px-1 py-0.5 font-semibold text-red-800">İptal</span>
                ) : (
                  <>{minutes === 0 ? 'Şimdi' : `${minutes} dk`} <span className="rounded bg-slate-100 px-1 py-0.5 font-semibold text-slate-700">Planlı</span></>
                )}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function LiveArrivalRows({ code, name, now, compact = false, live, direction = '', lineCode }: {
  code: string; name: string; now: number; direction?: string; lineCode?: string; compact?: boolean; live?: LiveRequestResult | null;
}) {
  if (live === undefined || live?.kind === 'unauthorized') return null;
  const liveStop = live?.kind === 'success' ? live.stops.get(code) : undefined;
  const age = liveStop?.status === 'available' ? now - Date.parse(liveStop.updatedAt) : Infinity;
  const fresh = liveStop?.status === 'available' && age >= -15_000 && age < liveFreshnessMs ? liveStop : null;
  const arrivals = matchingDepartures(fresh?.arrivals ?? [], direction).filter(row =>
    (!lineCode || row.lineCode === lineCode) && Date.parse(row.estimatedAt) + 60_000 > now)
    .sort((left, right) => Date.parse(left.estimatedAt) - Date.parse(right.estimatedAt)).slice(0, compact ? 2 : direction ? undefined : 4);

  return (
    <div className="border-t border-emerald-100 bg-emerald-50/40 px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <p className="text-xs font-semibold text-emerald-900">Canlı tahmin</p>
        {fresh && <p className="text-[11px] text-gray-600">Güncelleme <time dateTime={fresh.updatedAt}>{istanbulTime.format(new Date(fresh.updatedAt))}</time></p>}
      </div>
      {arrivals.length > 0 ? (
        <ul className="divide-y divide-emerald-100" aria-label={`${name} canlı tahminleri`}>
          {arrivals.map(({ lineCode, direction, estimatedAt }) => {
            const departure = new Date(estimatedAt);
            const minutes = Math.max(0, Math.ceil((departure.getTime() - now) / 60_000));
            return (
              <li key={JSON.stringify([lineCode, direction, estimatedAt])} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 py-2">
                <strong className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-900">{lineCode}</strong>
                <span className="text-sm leading-snug text-gray-800 wrap-break-word"><span className="sr-only">Yön </span>{direction}</span>
                <div className="grid justify-items-end gap-0.5 whitespace-nowrap tabular-nums text-emerald-900">
                  <time dateTime={estimatedAt} className="text-sm leading-tight font-bold">{istanbulTime.format(departure)}</time>
                  <span className="text-[11px] leading-tight">{minutes === 0 ? 'Şimdi' : `${minutes} dk`}</span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-gray-600">
          {live === null ? 'Canlı tahmin yükleniyor…' : fresh ? 'Yaklaşan otobüs tahmini bulunamadı.' : 'Canlı tahmin şu anda alınamıyor.'}
        </p>
      )}
    </div>
  );
}

function DepartureBoard({ stop, now, compact = false, live }: {
  stop: NearbyDeparturesStop; now: number; compact?: boolean; live?: LiveRequestResult | null;
}) {
  const notices = Array.isArray(stop.cancellations) ? stop.cancellations.filter(isCancellation) : [];

  return (
    <>
      {stop.cancellationsUnavailable === true && (
        <p className="bg-amber-50 px-3 py-2 text-xs text-amber-950">
          İptal durumu tam olarak doğrulanamadı. Planlı saatler değişebilir.
        </p>
      )}
      {stop.timetable === 'iett-weekly' && (
        <p className="px-3 py-1.5 text-xs text-gray-600">
          İETT haftalık tarifesi · ≈ Yaklaşık durak saati. Özel günlerde saatler değişebilir.
          {stop.incompleteSchedule && stop.departures.length > 0 && ' Yalnızca doğrulanan hatlar gösteriliyor.'}
        </p>
      )}
      <DepartureRows stop={stop} now={now} compact={compact} />
      {stop.stopCode && live !== undefined && (
        <LiveArrivalRows code={stop.stopCode} name={stop.name} now={now} compact={compact} live={live} />
      )}
      {notices.length > 0 && (
        <details open={notices.length === 1} className="border-t border-amber-100 bg-amber-50/50 text-xs text-amber-950">
          <summary className="cursor-pointer px-3 py-2 font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-soft-blue">
            İptal duyuruları <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 tabular-nums">{notices.length}</span>
          </summary>
          <ul className="divide-y divide-amber-100 px-3" aria-label="Yayımlanan sefer iptalleri">
            {notices.map(({ lineCode, origin, scheduledAt, message, sourceUrl }) => (
              <li key={JSON.stringify([lineCode, origin, scheduledAt, message])} className="grid gap-1 py-2">
                <p className="font-semibold">{lineCode} · İptal duyurusu</p>
                <p>{origin} kalkışı · <time dateTime={scheduledAt}>{istanbulNoticeDate.format(new Date(scheduledAt))}</time></p>
                {message && <p className="wrap-break-word">{message}</p>}
                {sourceUrl?.startsWith('https://') && (
                  <a href={sourceUrl} target="_blank" rel="noreferrer" className="w-fit font-medium underline underline-offset-2">İETT duyurusu</a>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function StopDepartures({ stop, now, compact, showDistance, favoriteButton, live }: {
  stop: NearbyDeparturesStop;
  now: number;
  compact: boolean;
  showDistance: boolean;
  favoriteButton: ReactNode;
  live?: LiveRequestResult | null;
}) {
  const distance = stop.distanceMeters < 1_000
    ? `${meters.format(stop.distanceMeters)} m`
    : `${kilometers.format(stop.distanceMeters / 1_000)} km`;
  const stopSlug = compact && stop.stopCode && /^\d{1,12}$/u.test(stop.stopCode)
    ? buildDurakSlug(stop.name, stop.stopCode) : null;
  const stopHref = stopSlug && !stopSlug.startsWith('-') && !BROKEN_DURAK_SLUGS.has(stopSlug) ? `/otobus-duraklari/${stopSlug}` : null;
  const Heading = compact ? 'h4' : 'h3';

  return (
    <li className="overflow-hidden rounded-xl border border-gray-200">
      <div className="flex items-start gap-2 bg-slate-50 px-3 py-2 text-brand-dark-blue">
        <BusFront aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <Heading className="text-sm leading-snug font-bold wrap-break-word">
            {stopHref ? <Link href={stopHref} prefetch={false} className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue">{stop.name}</Link> : stop.name}
          </Heading>
          {stop.stopCode && <p className="text-xs text-gray-600">Durak {stop.stopCode}</p>}
        </div>
        {showDistance && (
          <span className="shrink-0 self-center text-xs whitespace-nowrap text-gray-600" title="Kuş uçuşu uzaklık">
            <span className="sr-only">Kuş uçuşu </span>{distance}
          </span>
        )}
        {favoriteButton}
      </div>
      <DepartureBoard stop={stop} now={now} compact={compact} live={live} />
    </li>
  );
}

export default function TransitNearbyDepartures(props: TransitNearbyDeparturesProps) {
  const { exactStopCode } = props;
  const nearby = exactStopCode === undefined ? props : null;
  const compact = nearby?.compact ?? false;
  const favoriteStopId = nearby?.favoriteStopId;
  const favorites = useStopFavorites(Boolean(nearby), nearby?.onFavoriteRemoved);
  const name = nearby?.anchor.name;
  const latitude = nearby?.anchor.latitude;
  const longitude = nearby?.anchor.longitude;
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const loginButton = useRef<HTMLButtonElement>(null);
  const authDialog = useRef<HTMLDivElement>(null);
  const { isAuthenticated, isLoading: authLoading, user } = useAppSelector((state) => state.user);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<RequestResult | null>(null);
  const [liveResponse, setLiveResponse] = useState<LiveRequestResult | null>(null);
  const [liveAttempt, setLiveAttempt] = useState(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const requestedStopCode = exactStopCode ?? /^code:(\d{1,12})$/u.exec(favoriteStopId ?? '')?.[1];
  const bus = props.exactStopCode !== undefined ? props.bus : undefined;
  const showDirections = Boolean(props.exactStopCode && !bus && props.showDirections);
  const groupDirections = showDirections || !!bus;
  const accountId = !authLoading && isAuthenticated ? user?.id : undefined;
  const { direction: selectedDirection, select } = useStopDirection(showDirections && !authLoading ? exactStopCode : undefined, accountId);
  const direction = bus?.direction ?? selectedDirection;
  const requestKey = JSON.stringify([latitude, longitude, requestedStopCode, attempt, groupDirections]);
  const current = response?.key === requestKey ? response : null;
  const nearbyStops = current?.kind === 'success' ? current.stops : [];
  const stops = favoriteStopId ? nearbyStops.filter((stop) => getFavoriteStopId(stop) === favoriteStopId).slice(0, 1)
    : nearbyStops.slice(0, compact ? 2 : undefined);
  const fullBoard = exactStopCode === undefined ? undefined : nearbyStops.find((stop) => stop.stopCode === exactStopCode);
  const exactStop = fullBoard && groupDirections ? boardForDirection(fullBoard, direction, bus?.lineCode) : fullBoard;
  const hasStops = nearby ? stops.length > 0 : Boolean(exactStop);
  const displayedStops = nearby ? stops : exactStop ? [exactStop] : [];
  const hasUpcoming = displayedStops.some((stop) => stop.departures.some((row) =>
    row.source === 'scheduled' && Date.parse(row.departureAt) >= now));
  const stopStatus = !current || (current.kind === 'success' && current.pending && !hasUpcoming) ? 'loading' : current.kind === 'error' ? 'error' : hasUpcoming ? 'ready' : 'empty';
  // The exact stop is known even when the public schedule is still loading or unavailable.
  const liveStopCodes = exactStopCode && stopCodePattern.test(exactStopCode) ? exactStopCode
    : [...new Set(displayedStops.flatMap(({ stopCode }) => stopCode && stopCodePattern.test(stopCode) ? [stopCode] : []))].slice(0, 3).join(',');
  const liveKey = accountId !== undefined && liveStopCodes ? JSON.stringify([accountId, liveStopCodes, attempt, liveAttempt, groupDirections]) : null;
  const live = liveKey ? liveResponse?.key === liveKey ? liveResponse : null : undefined;
  const liveBoard = live?.kind === 'success' && exactStopCode ? live.stops.get(exactStopCode) : undefined;
  const directions = showDirections ? availableDirections([
    direction,
    ...(fullBoard?.departures.map(row => row.direction) ?? []),
    ...(liveBoard?.status === 'available' && now - Date.parse(liveBoard.updatedAt) < liveFreshnessMs
      ? liveBoard.arrivals.map(row => row.direction) : []),
  ]) : [];
  const needsLogin = Boolean(liveStopCodes) && !authLoading && (!isAuthenticated || live?.kind === 'unauthorized');
  const liveExpiry = live?.kind === 'success' ? Math.min(...[...live.stops.values()].flatMap((stop) => {
    if (stop.status !== 'available') return [];
    const expiresAt = Date.parse(stop.updatedAt) + liveFreshnessMs;
    return expiresAt > now ? [expiresAt] : [];
  })) : Infinity;
  const title = !nearby || favoriteStopId ? 'Yaklaşan seferler' : compact ? 'En yakın duraklar' : 'Yakındaki seferler';
  const foundMessage = !nearby ? 'Sefer bilgileri yüklendi.'
    : favoriteStopId ? `${compact ? 'Durağın' : 'Favori durağın'} sefer bilgileri yüklendi.` : `${stops.length} yakın İETT durağı bulundu.`;
  const emptyMessage = !nearby ? 'Bu durak için sefer bilgisi bulunamadı.'
    : favoriteStopId ? `Bu ${compact ? 'durak' : 'favori durak'} için sefer bilgisi bulunamadı.` : 'Bu konumun yakınında İETT durağı bulunamadı.';
  const listLabel = favoriteStopId ? (compact ? 'Seçilen İETT durağı' : 'Favori İETT durağı') : 'Yakındaki İETT durakları';
  const onClose = nearby?.onClose;
  const focusOnOpen = Boolean(nearby);
  const Heading = compact ? 'h3' : 'h2';
  const retry = () => {
    heading.current?.focus({ preventScroll: true });
    setAttempt((previous) => previous + 1);
  };
  const closeAuthModal = () => {
    setAuthModalOpen(false);
    if (live?.kind === 'unauthorized') setLiveAttempt((previous) => previous + 1);
    window.requestAnimationFrame(() => (loginButton.current ?? heading.current)?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    if (focusOnOpen) heading.current?.focus({ preventScroll: true });
  }, [latitude, longitude, name, focusOnOpen]);

  useEffect(() => {
    if (authModalOpen) authDialog.current?.focus({ preventScroll: true });
  }, [authModalOpen]);

  useEffect(() => {
    if (!Number.isFinite(liveExpiry)) return;
    const timeout = window.setTimeout(() => setNow(Date.now()), Math.max(0, liveExpiry - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [liveExpiry]);

  useEffect(() => {
    function tick() {
      if (!document.hidden) setNow(Date.now());
    }
    const clock = window.setInterval(tick, 15_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    // Use the same stop-specific schedules and cache as the detail page.
    if (requestedStopCode) {
      params.set('stopCode', requestedStopCode);
      if (groupDirections) params.set('scope', 'directions');
    } else if (latitude !== undefined && longitude !== undefined) {
      params.set('lat', latitude.toFixed(5));
      params.set('lng', longitude.toFixed(5));
    }
    let lastStartedAt = -Infinity;
    let loading = false;
    async function refreshBoard() {
      if (controller.signal.aborted || document.hidden || loading || Date.now() - lastStartedAt < boardRefreshMs) return;
      const initial = lastStartedAt === -Infinity;
      lastStartedAt = Date.now();
      loading = true;
      try {
        // Background refreshes keep the checked board in place, including confirmed cancellations.
        const stream = initial && exactStopCode && typeof ReadableStream !== 'undefined' && typeof TextDecoder !== 'undefined';
        const result = await fetch(`/api/transit/nearby-departures?${params}`, {
          signal: controller.signal, cache: 'no-store',
          headers: { Accept: stream ? 'application/x-ndjson' : 'application/json' },
        });
        if (controller.signal.aborted) return;
        if (result.status === 400) {
          setResponse({ key: requestKey, kind: 'outside' });
          return;
        }
        if (!result.ok) throw new Error('Sefer bilgisi alınamadı.');
        function display(data: unknown, pending: boolean) {
          if (controller.signal.aborted) return;
          const stops = readStops(data, requestedStopCode);
          const receivedAt = Date.now();
          setNow(receivedAt);
          setResponse({ key: requestKey, kind: 'success', stops, pending, receivedAt });
        }
        const checked = await readDepartureBoard(result, data => {
          if (stream) display(data, true);
        });
        display(checked, false);
      } catch {
        if (controller.signal.aborted) return;
        const time = Date.now();
        setResponse(previous => previous?.key === requestKey && previous.kind === 'success'
          && previous.stops.length > 0 && time - previous.receivedAt < 2 * boardRefreshMs
          ? { ...previous, pending: false, refreshFailed: true }
          : { key: requestKey, kind: 'error' });
      } finally {
        loading = false;
      }
    }
    const run = () => { void refreshBoard(); };
    run();
    // Only auto-refresh an exact public stop. Never periodically resend nearby coordinates.
    const timer = exactStopCode ? window.setInterval(run, boardRefreshMs) : undefined;
    const resume = () => { if (exactStopCode || lastStartedAt === -Infinity) run(); };
    document.addEventListener('visibilitychange', resume);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [latitude, longitude, exactStopCode, requestedStopCode, requestKey, groupDirections]);

  useEffect(() => {
    if (!liveKey) return;
    const key: string = liveKey;
    const controller = new AbortController();
    const stopCodes = new Set(liveStopCodes.split(','));
    const params = new URLSearchParams({ stopCodes: liveStopCodes });
    if (groupDirections) params.set('scope', 'directions');
    let lastStartedAt = -Infinity;
    let loading = false;
    let authExpired = false;

    async function refreshLive() {
      if (controller.signal.aborted || document.hidden || loading || authExpired || Date.now() - lastStartedAt < liveRefreshMs) return;
      lastStartedAt = Date.now();
      loading = true;
      try {
        const result = await fetch(`/api/transit/nearby-departures/live?${params}`, {
          cache: 'no-store', credentials: 'include', signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (result.status === 401) {
          authExpired = true;
          setLiveResponse({ key, kind: 'unauthorized' });
          return;
        }
        if (!result.ok) throw new Error('Canlı tahmin alınamadı.');
        const data: { stops?: unknown } | null = await result.json();
        if (!Array.isArray(data?.stops)) throw new Error('Geçersiz canlı tahmin.');
        const updates = new Map<string, NearbyLiveStop>();
        for (const update of data.stops) {
          if (isLiveStop(update) && stopCodes.has(update.stopCode)) updates.set(update.stopCode, update);
        }
        if (!controller.signal.aborted) {
          setNow(Date.now());
          setLiveResponse({ key, kind: 'success', stops: updates });
        }
      } catch {
        if (!controller.signal.aborted) setLiveResponse({ key, kind: 'error' });
      } finally {
        loading = false;
      }
    }

    const refresh = () => { void refreshLive(); };
    refresh();
    const timer = window.setInterval(refresh, liveRefreshMs);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [liveKey, liveStopCodes, groupDirections]);

  return (
    <>
    <section
      aria-labelledby={headingId}
      data-stop-status={stopStatus}
      className={nearby ? 'grid min-h-0 grid-rows-[auto_minmax(0,1fr)]' : showDirections
        ? 'grid h-[22rem] min-h-0 grid-rows-[auto_auto_minmax(0,1fr)]'
        : 'grid h-[19rem] min-h-0 grid-rows-[auto_minmax(0,1fr)]'}
      onKeyDown={(event) => {
        if (onClose && event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className={`flex items-start gap-1 border-b border-gray-100 pt-2 pb-1.5 ${nearby ? '' : 'min-h-[55px]'} ${compact ? '' : 'px-3'}`}>
        <div className="min-w-0 flex-1 self-center">
          <Heading ref={heading} id={headingId} tabIndex={-1} className="w-fit rounded-sm text-base font-bold text-brand-dark-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
            {title}
          </Heading>
          {nearby && <p className="truncate text-xs text-gray-600" title={name}>{name} · İETT</p>}
        </div>
        {nearby && favoriteStopId && requestedStopCode && !hasStops && favorites.star({
          ...nearby.anchor, id: favoriteStopId, stopCode: requestedStopCode,
        })}
        {current?.kind === 'success' && (
          <button type="button" aria-label="Seferleri yenile" title="Seferleri yenile" onClick={retry} className={iconButton}>
            <RefreshCw aria-hidden="true" className="size-4" />
          </button>
        )}
        {onClose && (
          <button type="button" aria-label={favoriteStopId ? 'Yaklaşan seferleri kapat' : 'Yakındaki seferleri kapat'} title="Kapat" onClick={onClose} className={iconButton}>
            <X aria-hidden="true" className="size-5" />
          </button>
        )}
      </header>
      {showDirections && (
        <label className="flex min-w-0 items-center gap-2 px-2.5 pt-2 text-sm font-semibold text-brand-dark-blue">
          Yön
          <select value={direction} onChange={event => select(event.target.value)} aria-label="Otobüs yönü"
            className="min-h-10 min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium">
            <option value="">Tüm yönler</option>
            {directions.map(name => <option key={name} value={name}>{name} yönü</option>)}
          </select>
        </label>
      )}
      <div
        key={direction}
        className={compact ? 'min-h-0 pt-2.5' : nearby
          ? 'min-h-0 overflow-y-auto overscroll-contain p-2.5'
          : 'min-h-0 overflow-y-auto p-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-soft-blue'}
        tabIndex={nearby ? undefined : 0}
        role={nearby ? undefined : 'group'}
        aria-labelledby={nearby ? undefined : headingId}
      >
        {needsLogin && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 rounded-lg border border-blue-100 bg-blue-50/70 px-2.5 py-1.5 text-xs text-brand-dark-blue">
            <span className="flex items-center gap-1.5"><LockKeyhole aria-hidden="true" className="size-3.5 shrink-0" />Canlı tahminler üyeler için</span>
            <button ref={loginButton} type="button" onClick={() => {
              if (props.exactStopCode !== undefined && !isAuthenticated) props.onLoginRequest?.();
              setAuthModalOpen(true);
            }}
              className="min-h-8 rounded px-1 font-semibold text-brand-soft-blue underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
              {live?.kind === 'unauthorized' ? 'Yeniden giriş yap' : 'Giriş yap'}
            </button>
          </div>
        )}
        {props.exactStopCode !== undefined && (
          <LiveArrivalRows code={props.exactStopCode} name={exactStop?.name ?? props.stopName ?? props.exactStopCode} now={now} live={live} direction={direction} lineCode={bus?.lineCode} />
        )}
        <div role="status" className={hasStops ? 'sr-only' : nearby ? undefined : 'grid min-h-32 place-items-center text-center'}>
          {!current && (
            <p className="flex items-center gap-2 p-1 text-sm text-gray-700">
              <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" /> Seferler yükleniyor… İptal duyuruları kontrol ediliyor.
            </p>
          )}
          {current?.kind === 'success' && (
            <p className="p-1 text-sm text-gray-700">{hasStops ? foundMessage : emptyMessage}</p>
          )}
          {current?.kind === 'outside' && <p className="p-1 text-sm text-gray-700">{nearby ? 'Yakındaki seferler İstanbul’daki İETT durakları için gösteriliyor.' : emptyMessage}</p>}
          {current?.kind === 'error' && <p className="p-1 text-sm text-gray-700">{nearby ? 'Sefer bilgisi' : 'Planlı saatler'} şu anda alınamadı.</p>}
        </div>
        {current?.kind === 'error' && (
          <button type="button" onClick={retry} className="min-h-10 rounded px-1 text-sm font-semibold text-brand-soft-blue underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">Tekrar dene</button>
        )}
        {exactStop && current?.kind === 'success' && (
          <>
            <p className="px-3 pb-1 text-xs text-gray-600">
              Planlı saatler · <time dateTime={new Date(current.receivedAt).toISOString()}>
                {istanbulTime.format(new Date(current.receivedAt))}
              </time> itibarıyla
            </p>
            {current.pending && <p role="status" className="bg-amber-50 px-3 py-2 text-xs text-amber-950">
              İptal duyuruları kontrol ediliyor…
            </p>}
            {current.refreshFailed && <p role="status" className="bg-amber-50 px-3 py-2 text-xs text-amber-950">
              Güncelleme tamamlanamadı. İptal durumunu tekrar kontrol edin.
            </p>}
            <DepartureBoard stop={exactStop} now={now} />
          </>
        )}
        {nearby && stops.length > 0 && (
          <ol className={`grid gap-2 ${compact && stops.length > 1 ? 'md:grid-cols-2' : ''}`} aria-label={listLabel}>
            {stops.map((stop) => (
              <StopDepartures
                key={stop.stopId}
                stop={stop}
                now={now}
                compact={compact}
                showDistance={!favoriteStopId}
                favoriteButton={favorites.star({
                  id: getFavoriteStopId(stop), name: stop.name, stopCode: stop.stopCode ?? undefined,
                  latitude: stop.coordinate[0], longitude: stop.coordinate[1],
                })}
                live={live}
              />
            ))}
          </ol>
        )}
        {favorites.feedback}
      </div>
    </section>
    {authModalOpen && createPortal(
      <div ref={authDialog} role="dialog" aria-modal="true" aria-label="Canlı tahminler için giriş yap" tabIndex={-1}
        className="fixed inset-0 z-[10001] outline-none"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            closeAuthModal();
          }
        }}>
        <AuthModal isOpen onClose={closeAuthModal} onSignedIn={userId => {
          if (exactStopCode && showDirections && !isAuthenticated) keepGuestDirection(exactStopCode, userId);
        }} />
      </div>, document.body,
    )}
    </>
  );
}
