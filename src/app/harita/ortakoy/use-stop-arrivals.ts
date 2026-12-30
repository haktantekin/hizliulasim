import { useEffect, useState } from 'react';
import { waitForStillFrame } from './line-detail';
import { currentArrivals, readFeed, refreshMs, type Feed } from './stop-board';

// The board and the selected line share one subscription policy. The parent
// keys the component by platform so a previous stop's ETA cannot flash.
export function useStopArrivals(code: string, enabled: boolean, retry: number, attempt: number, moving?: () => boolean) {
  const [live, setLive] = useState<Feed | 'auth' | 'error' | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!enabled || !/^\d{1,12}$/.test(code)) return;
    let closed = false,
      authRequired = false,
      nextAt = 0;
    let pending: AbortController | undefined;
    async function poll() {
      if (closed || document.hidden || authRequired) return;
      const time = Date.now();
      // The initial response sets its own clock. Until a feed exists,
      // avoid a second render while the selected stop is opening.
      if (nextAt) setNow(time);
      if (pending || time < nextAt) return;
      nextAt = time + refreshMs;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 12_000);
      try {
        const response = await fetch(
          '/api/transit/nearby-departures/live?scope=directions&timing=countdown&stopCodes=' + code,
          { credentials: 'same-origin', cache: 'no-store', signal: controller.signal },
        );
        if (closed) return;
        // Start the request immediately. Only defer parsing and panel
        // updates on a compact map while its camera is in flight.
        if (moving) {
          const ready = waitForStillFrame(controller.signal, moving);
          if (ready) await ready;
          if (closed) return;
        }
        if (response.status === 401) {
          authRequired = true;
          setLive('auth');
          return;
        }
        if (!response.ok) throw Error('Canlı tahmin alınamadı');
        const data = readFeed(await response.json(), code);
        if (!closed) {
          setNow(Date.now());
          setLive(data);
        }
      } catch {
        if (!closed) setLive('error');
      } finally {
        clearTimeout(timeout);
        pending = undefined;
      }
    }
    void poll();
    const timer = setInterval(poll, 5000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      closed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
      pending?.abort();
    };
  }, [code, enabled, retry, attempt, moving]);

  const feed = enabled && live && typeof live === 'object' ? live : null;
  const rows = feed && currentArrivals(feed, now);
  return { live, feed, rows, reset: () => setLive(null) };
}
