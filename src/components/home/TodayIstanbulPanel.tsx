'use client';

import Link from 'next/link';
import { Activity, CloudSun, MapPin, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { WeatherContext } from '@/lib/recommendations/contracts';
import {
  buildDailySummarySlots,
  parseActiveAlertCount,
  parseActiveAlertTotal,
  parseDailyRecommendationsResponse,
  parseTrafficSummary,
} from './daily-recommendations-state';

interface SummaryState {
  weather: WeatherContext | null;
  weatherLoaded: boolean;
  traffic: { index: number; label: string } | null;
  trafficLoaded: boolean;
  alertCount: number | null;
  alertsLoaded: boolean;
}

function temperatureLabel(weather: WeatherContext | null): string | null {
  const temperature = weather?.temperatureC;
  return typeof temperature === 'number' ? `${Math.round(temperature)}°` : null;
}

const summaryPresentation: Record<'weather' | 'traffic' | 'alerts', { label: string; icon: LucideIcon; iconClass: string }> = {
  weather: { label: 'Hava', icon: CloudSun, iconClass: 'text-sky-500' },
  traffic: { label: 'Trafik', icon: Activity, iconClass: 'text-amber-500' },
  alerts: { label: 'Ulaşım uyarısı', icon: TriangleAlert, iconClass: 'text-brand-orange' },
};

function SummaryPlaceholder({ metric }: { metric: keyof typeof summaryPresentation }) {
  const { label, icon: Icon, iconClass } = summaryPresentation[metric];
  return (
    <div aria-label={`${label} yükleniyor`} className="min-h-[76px] rounded-xl border border-white bg-white/90 p-3 shadow-sm">
      <div className="flex items-center gap-2 text-xs font-semibold text-gray-500">
        <Icon aria-hidden className={`h-4 w-4 ${iconClass}`} /> {label}
      </div>
      <div aria-hidden className="mt-2 h-5 w-24 animate-pulse rounded bg-slate-200" />
    </div>
  );
}

function SummaryUnavailable({ metric }: { metric: keyof typeof summaryPresentation }) {
  const { label, icon: Icon, iconClass } = summaryPresentation[metric];
  return (
    <div className="min-h-[76px] rounded-xl border border-white bg-white/90 p-3 shadow-sm">
      <div className="flex items-center gap-2 text-xs font-semibold text-gray-500">
        <Icon aria-hidden className={`h-4 w-4 ${iconClass}`} /> {label}
      </div>
      <p className="mt-2 text-sm font-semibold text-gray-400">Şu an alınamıyor</p>
    </div>
  );
}

export default function TodayIstanbulPanel() {
  const [summary, setSummary] = useState<SummaryState>({
    weather: null,
    weatherLoaded: false,
    traffic: null,
    trafficLoaded: false,
    alertCount: null,
    alertsLoaded: false,
  });

  useEffect(() => {
    const controller = new AbortController();
    async function loadWeather() {
      let weather: WeatherContext | null = null;
      try {
        const response = await fetch('/api/recommendations/today', { cache: 'no-store', signal: controller.signal });
        if (response.ok) weather = parseDailyRecommendationsResponse(await response.json())?.context.weather ?? null;
      } catch {
        // Weather is an optional, independently rendered summary metric.
      }
      if (!controller.signal.aborted) {
        setSummary((current) => ({ ...current, weather, weatherLoaded: true }));
      }
    }
    async function loadTraffic() {
      let traffic: SummaryState['traffic'] = null;
      try {
        const response = await fetch('/api/traffic', { signal: controller.signal });
        if (response.ok) traffic = parseTrafficSummary(await response.json());
      } catch {
        // Traffic is an optional, independently rendered summary metric.
      }
      if (!controller.signal.aborted) {
        setSummary((current) => ({ ...current, traffic, trafficLoaded: true }));
      }
    }
    async function loadAlerts() {
      let alertCount: number | null = null;
      try {
        const response = await fetch('/api/iett/duyurular?limit=1', { cache: 'no-store', signal: controller.signal });
        if (response.ok) {
          const body: unknown = await response.json();
          alertCount = parseActiveAlertTotal(response.headers.get('x-hizliulasim-alert-total'))
            ?? parseActiveAlertCount(body);
        }
      } catch {
        // Alerts are an optional, independently rendered summary metric.
      }
      if (!controller.signal.aborted) {
        setSummary((current) => ({ ...current, alertCount, alertsLoaded: true }));
      }
    }
    void loadWeather();
    void loadTraffic();
    void loadAlerts();
    return () => controller.abort();
  }, []);

  const { weather } = summary;
  const weatherTemperature = temperatureLabel(weather);
  const summarySlots = buildDailySummarySlots({
    weather: { loaded: summary.weatherLoaded, available: weather !== null },
    traffic: { loaded: summary.trafficLoaded, available: summary.traffic !== null },
    alerts: { loaded: summary.alertsLoaded, available: summary.alertCount !== null },
  });

  return (
    <section aria-labelledby="today-istanbul-title" className="mt-5 overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-slate-50 via-white to-orange-50 shadow-sm">
      <div className="px-4 py-4 md:px-5">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-dark-blue text-white">
            <MapPin aria-hidden className="h-4 w-4" />
          </span>
          <div>
            <h2 id="today-istanbul-title" className="text-lg font-bold text-brand-soft-blue">Bugün İstanbul</h2>
            <p className="text-xs text-gray-500">Hava durumu, trafik ve ulaşım uyarıları</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {summarySlots.map((slot) => {
            if (slot.status === 'loading') return <SummaryPlaceholder key={slot.key} metric={slot.key} />;
            if (slot.status === 'unavailable') return <SummaryUnavailable key={slot.key} metric={slot.key} />;
            if (slot.key === 'weather' && weather) {
              return (
                <div key={slot.key} className="min-h-[76px] rounded-xl border border-white bg-white/90 p-3 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-semibold text-gray-500">
                    <CloudSun aria-hidden className="h-4 w-4 text-sky-500" /> Hava
                  </div>
                  <p className="mt-2 text-sm font-bold text-gray-900">{weather.summary}{weatherTemperature ? ` · ${weatherTemperature}` : ''}</p>
                </div>
              );
            }
            if (slot.key === 'traffic' && summary.traffic) {
              return (
                <div key={slot.key} className="min-h-[76px] rounded-xl border border-white bg-white/90 p-3 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-semibold text-gray-500">
                    <Activity aria-hidden className="h-4 w-4 text-amber-500" /> Trafik
                  </div>
                  <p className="mt-2 text-sm font-bold text-gray-900">{summary.traffic.label} · {summary.traffic.index}/100</p>
                </div>
              );
            }
            if (slot.key === 'alerts' && summary.alertCount !== null) {
              return (
                <Link
                  key={slot.key}
                  href="/ulasim-durumu"
                  className="min-h-[76px] rounded-xl border border-white bg-white/90 p-3 shadow-sm transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand-orange"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-gray-500">
                    <TriangleAlert aria-hidden className="h-4 w-4 text-brand-orange" /> Ulaşım uyarısı
                  </div>
                  <p className="mt-2 text-sm font-bold text-gray-900">{summary.alertCount > 0 ? `${summary.alertCount} aktif duyuru` : 'Aktif duyuru yok'}</p>
                </Link>
              );
            }
            return <SummaryUnavailable key={slot.key} metric={slot.key} />;
          })}
        </div>
      </div>
    </section>
  );
}
