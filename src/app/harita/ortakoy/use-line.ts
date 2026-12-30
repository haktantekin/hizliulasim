import { requestLineFeed } from './line-start';
import { useEffect, useState } from 'react';
import { readVehicles } from './vehicles';

type Status = 'loading' | 'auth' | 'offline' | 'stale' | 'ok';
type Result = { status: Status; rows?: unknown; at?: number };
export function useVehicleFeed(enabled: boolean, endpoint: string, retry: number, session?: object) {
  const [result, setResult] = useState<Result>({ status: 'loading' });
  const [now, setNow] = useState<number>(0);
  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | undefined;
    let last = 0;
    async function refresh() {
      clearTimeout(timer);
      if (document.hidden || closed || controller) return;
      if (Date.now() - last < 60000) {
        timer = setTimeout(refresh, Math.max(100, 60000 - (Date.now() - last)));
        return;
      }
      last = Date.now();
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 20000);
      let next = true;
      try {
        const response = await requestLineFeed(endpoint, controller.signal, session);
        if (closed) return;
        if (response.status === 401) {
          setResult({ status: 'auth' });
          next = false;
          return;
        }
        if (!response.ok) throw Error();
        const at = Date.parse(response.headers.get('X-IETT-Live-Updated-At') || '') || Date.now();
        const rows: unknown = await response.json();
        if (!Array.isArray(rows)) throw Error();
        const stale = response.headers.get('X-IETT-Live-Cache') === 'STALE';
        if (!closed) {
          setResult({ status: stale ? 'stale' : 'ok', rows, at });
          setNow(Date.now());
        }
      } catch {
        if (!closed) setResult({ status: 'offline' });
      } finally {
        controller = undefined;
        clearTimeout(timeout);
        if (!closed && next) timer = setTimeout(refresh, 60000);
      }
    }
    const onVisibility = () => {
      setNow(Date.now());
      if (!document.hidden) void refresh();
    };
    const tick = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 5000);
    document.addEventListener('visibilitychange', onVisibility);
    void refresh();
    return () => {
      closed = true;
      clearInterval(tick);
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, endpoint, retry, session]);
  const status: Status = !enabled
    ? 'auth'
    : result.at && now - result.at > 180000
      ? 'stale'
      : result.status;
  return { status, now, rows: status === 'ok' ? result.rows : [], updated: result.at };
}
export function useLine(enabled: boolean, endpoint: string, retry: number) {
  const { rows, ...feed } = useVehicleFeed(enabled, endpoint, retry);
  return { ...feed, ...readVehicles(rows, feed.now) };
}
