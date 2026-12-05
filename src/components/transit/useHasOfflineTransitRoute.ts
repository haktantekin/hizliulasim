'use client';

import { useSyncExternalStore } from 'react';
import { hasOfflineTransitRoute, offlineTransitRouteChangeEvent } from '@/lib/transit/offline-route';

function subscribe(listener: () => void) {
  const events = [offlineTransitRouteChangeEvent, 'storage', 'pageshow'];
  events.forEach((event) => window.addEventListener(event, listener));
  return () => events.forEach((event) => window.removeEventListener(event, listener));
}

export function useHasOfflineTransitRoute() {
  return useSyncExternalStore(subscribe, hasOfflineTransitRoute, () => false);
}
