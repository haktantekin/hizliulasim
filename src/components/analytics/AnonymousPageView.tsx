'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { getAnalyticsPublicPath } from '@/app/api/analytics/page-view/path';
import { liveJourneyViewPath } from '@/lib/transit/live-journey';

const presenceInterval = 60_000;

function createTabId(): string | null {
  try {
    return globalThis.crypto?.randomUUID?.().toLowerCase() ?? null;
  } catch {
    return null;
  }
}

function report(event: 'page-view' | 'presence', tabId: string | null, page: { path: string | null; sequence: number | null }) {
  const headers: Record<string, string> = {};
  if (tabId) headers['X-Hizliulasim-Analytics-Tab'] = tabId;
  if (page.path) headers['X-Hizliulasim-Analytics-Path'] = page.path;
  if (page.sequence) headers['X-Hizliulasim-Analytics-Sequence'] = String(page.sequence);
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

      if (tabId.current === undefined) tabId.current = createTabId();
      const id = tabId.current;
      const now = performance.now();
      if (!view.sent) {
        view.sent = true;
        lastPresence.current = now;
        report('page-view', id, {
          path: publicPath,
          sequence: id ? ++pageSequence.current : null,
        });
      } else if (id && now - lastPresence.current >= presenceInterval) {
        lastPresence.current = now;
        report('presence', id, { path: publicPath, sequence: pageSequence.current });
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
