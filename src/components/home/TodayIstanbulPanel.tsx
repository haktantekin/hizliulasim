'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import { Activity, ChevronRight, CloudSun, TriangleAlert, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { buildIettLineHref, summarizeIettAlertMessage } from '@/components/iett/alert-presentation';
import { useSavedTransit } from '@/components/transit/useSavedTransit';
import { normalizeTransitAlerts } from '@/lib/transit/alerts';
import { useAppSelector } from '@/store/hooks';
import { parseDailyRecommendationsResponse, parseTrafficSummary } from './daily-recommendations-state';

const fiveMinutesMs = 5 * 60_000;
const publicSummarySettings = { staleTime: fiveMinutesMs, retry: false } as const;
const numericStopCode = /^\d{1,12}$/u;

async function fetchSummaryData(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error('Ulaşım verisi alınamadı.');
  return response.json();
}

async function fetchCurrentLineAlerts(signal: AbortSignal) {
  const response = await fetch('/api/iett/duyurular?preserveLineCodes=1', { signal });
  if (!response.ok || response.headers.get('x-hizliulasim-alert-source') !== 'current') return [];
  return normalizeTransitAlerts({ iett: await response.json() }).filter(({ lineCode }) => lineCode !== 'GENEL');
}

async function fetchPassingLineCodes(stopCode: string, signal: AbortSignal): Promise<string[]> {
  const payload = await fetchSummaryData(`/api/iett/durak-hatlar?kod=${stopCode}`, signal);
  if (!Array.isArray(payload)) return [];
  return [...new Set(payload.flatMap((line: { hatKodu?: unknown } | null) =>
    typeof line?.hatKodu === 'string' ? [line.hatKodu.trim().toLocaleUpperCase('tr-TR')] : []))];
}

function StatusMetric({ label, value, loading, icon: Icon }: { label: string; value?: string; loading: boolean; icon: LucideIcon }) {
  return (
    <div className="min-w-0 px-3 py-2">
      <dt className="flex items-center gap-1.5 text-xs font-medium text-gray-600">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-brand-soft-blue" /> {label}
      </dt>
      <dd className="mt-0.5 text-sm font-semibold text-brand-dark-blue">
        {value ?? <span className="text-xs font-normal text-gray-600">{loading ? 'Yükleniyor…' : 'Şu an alınamıyor'}</span>}
      </dd>
    </div>
  );
}

export default function TodayIstanbulPanel() {
  const weatherQuery = useQuery({
    ...publicSummarySettings, queryKey: ['home-istanbul-weather'],
    queryFn: async ({ signal }) => parseDailyRecommendationsResponse(await fetchSummaryData('/api/recommendations/today', signal))?.context.weather ?? null,
  });
  const trafficQuery = useQuery({
    ...publicSummarySettings, queryKey: ['home-istanbul-traffic'],
    queryFn: async ({ signal }) => parseTrafficSummary(await fetchSummaryData('/api/traffic', signal)),
  });
  const favoriteRoutes = useAppSelector((state) => state.user.favorites.routes);
  const { saved } = useSavedTransit();
  const savedStops = new Map<string, string>();
  for (const stop of saved.stops) {
    const stopCode = stop.stopCode ?? (stop.id.startsWith('code:') ? stop.id.slice(5) : '');
    if (numericStopCode.test(stopCode) && !savedStops.has(stopCode)) savedStops.set(stopCode, stop.name);
  }

  const alertsQuery = useQuery({
    queryKey: ['home-current-iett-line-alerts'],
    queryFn: ({ signal }) => fetchCurrentLineAlerts(signal),
    enabled: favoriteRoutes.length > 0 || savedStops.size > 0,
    staleTime: 60_000, retry: false,
  });
  const alerts = alertsQuery.isError ? [] : alertsQuery.data ?? [];
  const stopEntries = [...savedStops];
  const stopLineQueries = useQueries({
    queries: stopEntries.map(([stopCode]) => ({
      ...publicSummarySettings, queryKey: ['home-iett-lines-by-stop', stopCode],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchPassingLineCodes(stopCode, signal),
      enabled: alerts.length > 0,
    })),
  });
  const favoriteLineCodes = new Set(favoriteRoutes.map(({ id }) => id.trim().toLocaleUpperCase('tr-TR')));
  const stopNameByLine = new Map<string, string>();
  for (const [index, [, name]] of stopEntries.entries()) {
    for (const lineCode of stopLineQueries[index].data ?? []) {
      if (!stopNameByLine.has(lineCode)) stopNameByLine.set(lineCode, name);
    }
  }
  const relevantAlerts = alerts.flatMap((alert) => {
    const { lineCode } = alert;
    if (!lineCode) return [];
    const href = buildIettLineHref(lineCode);
    const favoriteLine = favoriteLineCodes.has(lineCode);
    const stopName = stopNameByLine.get(lineCode);
    return href && (favoriteLine || stopName) ? [{ ...alert, href, lineCode, favoriteLine, stopName }] : [];
  }).slice(0, 2);

  const weather = weatherQuery.data;
  const temperature = weather?.temperatureC;
  const traffic = trafficQuery.data;

  return (
    <section aria-labelledby="home-transit-status-title" className="rounded-2xl border border-blue-100 bg-white px-3 py-2.5 shadow-sm sm:px-4">
      <header className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 id="home-transit-status-title" className="text-base font-bold text-brand-dark-blue">Ulaşım Durumu</h2>
        <Link href="/ulasim-durumu" className="inline-flex min-h-9 items-center gap-0.5 rounded-lg text-xs font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue sm:text-sm">
          Tüm duyurular <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      </header>

      {relevantAlerts.length > 0 && (
        <ul aria-label="Kayıtlı hat ve durakların uyarıları" className="mb-2 grid gap-1.5">
          {relevantAlerts.map(({ id, href, lineCode, favoriteLine, stopName, message }) => (
            <li key={id}>
              <Link href={href} prefetch={false} className="flex min-h-11 items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-2.5 py-2 text-sm leading-snug text-brand-dark-blue hover:border-brand-orange focus-visible:outline-2 focus-visible:outline-brand-orange">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-orange" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold break-words">{lineCode} · {favoriteLine ? 'Favori hat' : `${stopName} durağından geçer`}</span>
                  <span className="block break-words">{summarizeIettAlertMessage(message, 125)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <dl aria-label="İstanbul hava ve trafik" className="grid grid-cols-2 divide-x divide-slate-200 rounded-xl bg-slate-50">
        <StatusMetric label="Hava" icon={CloudSun} loading={weatherQuery.isPending}
          value={weather ? [typeof temperature === 'number' ? `${Math.round(temperature)}°` : null, weather.summary].filter(Boolean).join(' · ') : undefined} />
        <StatusMetric label="Trafik" icon={Activity} loading={trafficQuery.isPending}
          value={traffic ? `${traffic.label} · ${traffic.index}/100` : undefined} />
      </dl>
    </section>
  );
}
