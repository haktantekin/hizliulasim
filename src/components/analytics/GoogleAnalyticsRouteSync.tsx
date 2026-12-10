'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

export default function GoogleAnalyticsRouteSync() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) window.syncGoogleAnalyticsRoute?.();
  }, [pathname]);

  return null;
}
