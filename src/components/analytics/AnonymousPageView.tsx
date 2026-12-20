'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { getAnalyticsPublicPath } from '@/app/api/analytics/page-view/path';
import { analyticsSourceHeader, classifyAnalyticsSource, type AnalyticsSource } from '@/app/api/analytics/page-view/source';
import { liveJourneyViewPath } from '@/lib/transit/live-journey';
import { nextAnalyticsPageIdentity } from './browserVisitorSession';
import { observeTraffic } from './trafficCheck';

const presenceInterval = 60_000;

function readArrivalSource(): AnalyticsSource {
  try {
    const entry = performance.getEntriesByType?.('navigation')[0];
    const landing = entry?.name ? new URL(entry.name) : window.location;
    if (landing.origin !== window.location.origin || landing.pathname.replace(/\/+$/, '') === liveJourneyViewPath) {
      return 'unattributed';
    }
    return classifyAnalyticsSource(landing.search, document.referrer, window.location.hostname);
  } catch {
    return 'unattributed';
  }
}

function report(event: 'page-view' | 'presence', visitorId: string | null, page: {
  path: string | null;
  sequence: number | null;
  source: AnalyticsSource | null;
}) {
  const headers: Record<string, string> = {};
  // Keep the existing WordPress header while sharing its opaque ID across tabs.
  if (visitorId) headers['X-Hizliulasim-Analytics-Tab'] = visitorId;
  if (page.path) headers['X-Hizliulasim-Analytics-Path'] = page.path;
  if (page.sequence) headers['X-Hizliulasim-Analytics-Sequence'] = String(page.sequence);
  if (page.source) headers[analyticsSourceHeader] = page.source;
  void fetch(`/api/analytics/${event}`, {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true,
    headers,
  }).then((response) => {
    if (visitorId && page.path && (event === 'page-view' || response.headers.get('X-Hizliulasim-Analytics-Events') === 'omit')) {
      return observeTraffic(response, visitorId);
    }
  }).catch(() => {});
}

export default function AnonymousPageView() {
  const pathname = usePathname();
  const currentView = useRef<{ pathname: string; sent: boolean } | null>(null);
  const arrivalSource = useRef<AnalyticsSource | null>(null);

  useEffect(() => {
    if (!pathname) return;
    const routePath = pathname.replace(/\/+$/, '');
    if (routePath === liveJourneyViewPath) {
      currentView.current = null;
      return;
    }

    if (currentView.current?.pathname !== pathname) {
      currentView.current = { pathname, sent: false };
    }
    const view = currentView.current;
    const publicPath = getAnalyticsPublicPath(pathname);
    let heartbeat: number | undefined;
    let retry: number | undefined;
    let activation = 0;
    let disposed = false;

    function isVisiblePage() {
      return !disposed && document.visibilityState === 'visible'
        && window.location.pathname.replace(/\/+$/, '') === routePath;
    }

    function stopReporting() {
      activation++;
      window.clearInterval(heartbeat);
      window.clearTimeout(retry);
    }

    async function reportVisiblePage() {
      stopReporting();
      if (!isVisiblePage()) return;
      const request = activation;
      const identity = await nextAnalyticsPageIdentity();
      if (request !== activation || !isVisiblePage()) return;
      if (!identity) {
        retry = window.setTimeout(reportVisiblePage, presenceInterval);
        return;
      }

      const { id, sequence } = identity;
      if (id) arrivalSource.current ??= readArrivalSource();
      const page = { path: publicPath, sequence, source: arrivalSource.current };
      if (!view.sent || id) report(view.sent ? 'presence' : 'page-view', id, page);
      view.sent = true;
      if (id) heartbeat = window.setInterval(() => {
        if (isVisiblePage()) report('presence', id, page);
      }, presenceInterval);
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') void reportVisiblePage();
      else stopReporting();
    }

    function onFocus() {
      void reportVisiblePage();
    }

    void reportVisiblePage();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    return () => {
      disposed = true;
      stopReporting();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
    };
  }, [pathname]);

  return null;
}
