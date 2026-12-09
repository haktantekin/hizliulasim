'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { liveJourneyViewPath } from '@/lib/transit/live-journey';

export default function AnonymousPageView() {
  const pathname = usePathname();
  const currentView = useRef<{ pathname: string; sent: boolean } | null>(null);

  useEffect(() => {
    if (!pathname) return;
    if (pathname === liveJourneyViewPath) {
      currentView.current = null;
      return;
    }

    if (currentView.current?.pathname !== pathname) {
      currentView.current = { pathname, sent: false };
    }
    const view = currentView.current;

    function reportVisibleView() {
      if (view.sent || document.visibilityState !== 'visible') return;

      view.sent = true;
      void fetch('/api/analytics/page-view', {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        keepalive: true,
      }).catch(() => {});
    }

    reportVisibleView();
    document.addEventListener('visibilitychange', reportVisibleView);
    return () => document.removeEventListener('visibilitychange', reportVisibleView);
  }, [pathname]);

  return null;
}
