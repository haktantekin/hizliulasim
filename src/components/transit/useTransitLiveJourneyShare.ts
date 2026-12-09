'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { isLiveJourneyToken, liveJourneyApiPath, liveJourneyViewPath, type LiveJourneySnapshot } from '@/lib/transit/live-journey';

interface ShareCredentials {
  readToken: string;
  writeToken: string;
}

interface ShareRun {
  source: symbol;
  credentials: ShareCredentials | null;
  posting: boolean;
  updating: boolean;
  ending: boolean;
  stopRequested: boolean;
  disposed: boolean;
  sentBody?: string;
  lastSuccess: number;
  lastAttempt: number;
  lastEndAttempt: number;
}

type SharePhase = 'idle' | 'starting' | 'active' | 'ending' | 'end-error';
interface ShareFeedback {
  source: symbol;
  phase: SharePhase;
  url?: string;
  message?: string;
}

const publishInterval = 5_000;
const heartbeatInterval = 20_000;
const reconnectMessage = 'Bağlantı kesildi. Güncelleme yeniden denenecek.';

function publisherRequest(method: 'POST' | 'PUT' | 'DELETE', body?: string, credentials?: ShareCredentials) {
  return fetch(liveJourneyApiPath, {
    method, body, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'strict-origin',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(credentials && { Authorization: `Bearer ${credentials.readToken}.${credentials.writeToken}` }),
    },
    keepalive: method === 'DELETE', signal: AbortSignal.timeout(10_000),
  });
}

export function useTransitLiveJourneyShare(source: symbol | null, getSnapshot: () => LiveJourneySnapshot | null) {
  const active = useRef<ShareRun | null>(null);
  const [feedback, setFeedback] = useState<ShareFeedback | null>(null);
  const view = feedback?.source === source ? feedback : null;

  async function end(run: ShareRun) {
    if (!run.credentials || run.ending) return;
    run.stopRequested = true;
    run.ending = true;
    run.lastEndAttempt = Date.now();
    if (!run.disposed) setFeedback({ source: run.source, phase: 'ending' });
    try {
      const response = await publisherRequest('DELETE', undefined, run.credentials);
      if (!response.ok && response.status !== 404 && response.status !== 410) throw new Error('Could not end the share');
      run.credentials = null;
      if (!run.disposed) setFeedback({ source: run.source, phase: 'idle', message: 'Paylaşım kapatıldı.' });
    } catch {
      if (!run.disposed) setFeedback({ source: run.source, phase: 'end-error',
        message: 'Paylaşım duraklatıldı. Bağlantı kurulunca kapatma yeniden denenecek.' });
    } finally {
      run.ending = false;
    }
  }

  const sync = useEffectEvent(async (run: ShareRun) => {
    if (run.source !== source || active.current !== run || !run.credentials || run.disposed || run.ending) return;
    if (run.stopRequested) {
      if (navigator.onLine && Date.now() - run.lastEndAttempt >= 10_000) void end(run);
      return;
    }
    if (document.visibilityState !== 'visible' || run.updating) return;
    const now = Date.now();
    if (now - run.lastAttempt < publishInterval) return;
    const snapshot = getSnapshot();
    if (!snapshot) return;
    const body = JSON.stringify(snapshot);
    if (body === run.sentBody && now - run.lastSuccess < heartbeatInterval) return;
    run.lastAttempt = now;
    run.updating = true;
    try {
      if (!navigator.onLine) throw new Error('Offline');
      const response = await publisherRequest('PUT', body, run.credentials);
      if (run.disposed || run.stopRequested) return;
      if (response.status === 404 || response.status === 410) {
        run.credentials = null;
        setFeedback({ source: run.source, phase: 'idle', message: 'Paylaşımın süresi doldu. Yeni bağlantı oluşturabilirsin.' });
        return;
      }
      if (response.status === 429) return;
      if (!response.ok) throw new Error('Could not update the share');
      run.sentBody = body;
      run.lastSuccess = Date.now();
      setFeedback((current) => current?.source === run.source && current.message === reconnectMessage
        ? { ...current, message: undefined } : current);
    } catch {
      if (!run.disposed && !run.stopRequested) setFeedback((current) => current?.source === run.source && current.phase === 'active'
        ? { ...current, message: reconnectMessage } : current);
    } finally {
      run.updating = false;
    }
  });

  useEffect(() => {
    if (!source) return;
    const run: ShareRun = { source, credentials: null, posting: false, updating: false, ending: false,
      disposed: false, stopRequested: false, lastSuccess: 0, lastAttempt: 0, lastEndAttempt: 0 };
    active.current = run;
    const syncRun = () => { void sync(run); };
    const timer = window.setInterval(syncRun, 2_000);
    const onPageHide = () => { run.stopRequested = true; void end(run); };
    document.addEventListener('visibilitychange', syncRun);
    window.addEventListener('online', syncRun);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      run.disposed = true;
      active.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncRun);
      window.removeEventListener('online', syncRun);
      window.removeEventListener('pagehide', onPageHide);
      void end(run);
    };
  }, [source]);

  async function startShare() {
    const run = active.current;
    if (!run || run.source !== source || run.posting || run.credentials) return;
    const snapshot = getSnapshot();
    if (!snapshot) return;
    run.stopRequested = false;
    run.posting = true;
    setFeedback({ source: run.source, phase: 'starting' });
    const body = JSON.stringify(snapshot);
    try {
      const response = await publisherRequest('POST', body);
      if (!response.ok) throw new Error('Could not create the share');
      const credentials = await response.json() as Partial<ShareCredentials>;
      if (!isLiveJourneyToken(credentials.readToken) || !isLiveJourneyToken(credentials.writeToken)) {
        throw new Error('Invalid share credentials');
      }
      run.credentials = { readToken: credentials.readToken, writeToken: credentials.writeToken };
      if (run.disposed || run.stopRequested) {
        await end(run);
        return;
      }
      run.sentBody = body;
      run.lastSuccess = Date.now();
      run.lastAttempt = run.lastSuccess;
      const url = new URL(liveJourneyViewPath, window.location.origin);
      url.hash = credentials.readToken;
      setFeedback({ source: run.source, phase: 'active', url: url.href });
    } catch {
      if (!run.disposed) setFeedback({ source: run.source, phase: 'idle',
        message: 'Bağlantı oluşturulamadı. Tekrar deneyebilirsin.' });
    } finally {
      run.posting = false;
    }
  }

  return {
    phase: view?.phase ?? 'idle' as SharePhase,
    url: view?.url,
    message: view?.message,
    start: startShare,
    stop: () => { if (active.current) void end(active.current); },
  };
}
