'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { getAnalyticsPublicPath } from '@/app/api/analytics/page-view/path';
import { analyticsSourceHeader, classifyAnalyticsSource, type AnalyticsSource } from '@/app/api/analytics/page-view/source';
import { liveJourneyViewPath } from '@/lib/transit/live-journey';

const presenceInterval = 60_000;

function createTabId(): string | null {
  try {
    return globalThis.crypto?.randomUUID?.().toLowerCase() ?? null;
  } catch {
    return null;
  }
}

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

function report(event: 'page-view' | 'presence', tabId: string | null, page: {
  path: string | null;
  sequence: number | null;
  source: AnalyticsSource | null;
}) {
  const headers: Record<string, string> = {};
  if (tabId) headers['X-Hizliulasim-Analytics-Tab'] = tabId;
  if (page.path) headers['X-Hizliulasim-Analytics-Path'] = page.path;
  if (page.sequence) headers['X-Hizliulasim-Analytics-Sequence'] = String(page.sequence);
  if (page.source) headers[analyticsSourceHeader] = page.source;
  void fetch(`/api/analytics/${event}`, {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true,
    headers,
  }).catch(() => {});
}

export default function AnonymousPageView() {
  const pathname = usePathname();
  const currentView = useRef<{ pathname: string; sent: boolean } | null>(null);
  const tabId = useRef<string | null | undefined>(undefined);
  const arrivalSource = useRef<AnalyticsSource | null>(null);
  const pageSequence = useRef(0);
  const lastPresence = useRef(0);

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
    let timer: number | undefined;

    function reportVisibleActivity() {
      window.clearTimeout(timer);
      if (document.visibilityState !== 'visible'
        || window.location.pathname.replace(/\/+$/, '') !== routePath) return;

      if (tabId.current === undefined) {
        tabId.current = createTabId();
        if (tabId.current) arrivalSource.current = readArrivalSource();
      }
      const id = tabId.current;
      const now = performance.now();
      if (!view.sent) {
        view.sent = true;
        lastPresence.current = now;
        report('page-view', id, {
          path: publicPath,
          sequence: id ? ++pageSequence.current : null,
          source: arrivalSource.current,
        });
      } else if (id && now - lastPresence.current >= presenceInterval) {
        lastPresence.current = now;
        report('presence', id, { path: publicPath, sequence: pageSequence.current, source: arrivalSource.current });
      }

      if (id) {
        const remaining = presenceInterval - (now - lastPresence.current);
        timer = window.setTimeout(reportVisibleActivity, Math.ceil(remaining));
      }
    }

    reportVisibleActivity();
    document.addEventListener('visibilitychange', reportVisibleActivity);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', reportVisibleActivity);
    };
  }, [pathname]);

  return null;
}
