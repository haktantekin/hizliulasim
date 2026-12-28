'use client';

import { BellRing, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { alertChange, loadLocal, writeLocal } from '@/lib/transit/stop-alert-device';
import { approachMessage, inAlertWindow, matchApproaches, ruleFavoriteId } from '@/lib/transit/stop-alerts';
import type { NearbyLiveDeparturesResponse } from '@/lib/transit/nearby-departures-contract';
import { useSavedTransit } from './useSavedTransit';

type Notice = ReturnType<typeof approachMessage> & { shown: number };

// WebViews without Web Push can display alerts only while the app is visible.
export default function ForegroundStopAlerts({ uid }: { uid: number }) {
  const [active, setActive] = useState(false);
  const [messages, setMessages] = useState<Notice[]>([]);
  const { saved, buses, ready } = useSavedTransit(active);
  useEffect(() => {
    function refresh() { setActive(loadLocal(uid).length > 0); }
    refresh();
    window.addEventListener(alertChange, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(alertChange, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [uid]);

  useEffect(() => {
    if (!active || !ready) return;
    const controller = new AbortController();
    let busy = false;
    async function poll() {
      const rows = loadLocal(uid);
      const ids = new Set([...saved.stops, ...buses].map(s => s.id));
      const valid = rows.filter(row => ids.has(ruleFavoriteId(row.rule)));
      if (rows.length !== valid.length) writeLocal(uid, valid);
      if (!valid.length) {
        setActive(false);
        return;
      }
      const codes = [...new Set(valid.filter(row => inAlertWindow(row.rule, Date.now())).map(row => row.rule.stopCode))];
      for (let i = 0; i < codes.length; i += 3) {
        const stops = codes.slice(i, i + 3).join(',');
        const response = await fetch('/api/transit/nearby-departures/live?scope=alerts&stopCodes=' + stops, {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(14000)]),
        });
        if (!response.ok) continue;
        const data: NearbyLiveDeparturesResponse = await response.json();
        if (controller.signal.aborted || document.hidden) return;
        const now = Date.now();
        const notices: Notice[] = [];
        const fired: string[] = [];
        // Reload after the network wait to respect edits/removals in other tabs.
        const next = loadLocal(uid).filter(row => {
          const board = data.stops.find(s => s.stopCode === row.rule.stopCode);
          if (board?.status !== 'available') return true;
          const match = matchApproaches(row.rule, board, row.tracks, now);
          if (!match) return true;
          row.tracks = match.tracks;
          for (const item of match.due) {
            fired.push(row.rule.stopCode);
            notices.push({ ...approachMessage(row.rule, row.name, item, now), shown: now });
            item.sent = true;
          }
          return !match.due.length || !!row.rule.weekdays;
        });
        writeLocal(uid, next, !next.length);
        if (notices.length) {
          setMessages(prev => [...prev.filter(m => m.eta > now), ...notices]);
          window.dispatchEvent(new CustomEvent('hu-stop-alert-fired', { detail: fired }));
        }
      }
    }
    function check() {
      if (busy || document.hidden) return;
      busy = true;
      const work = navigator.locks
        ? navigator.locks.request('hu-stop-alerts', { ifAvailable: true }, lock => lock ? poll() : undefined)
        : poll();
      void work.catch(() => undefined).finally(() => { busy = false; });
    }
    check();
    const timer = window.setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener(alertChange, check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener(alertChange, check);
    };
  }, [uid, active, ready, saved.stops, buses]);

  useEffect(() => {
    if (!messages.length) return;
    const timer = window.setTimeout(() => {
      setMessages(items => items.filter(m => m.eta > Date.now() && m.shown + 30000 > Date.now()));
    }, Math.max(0, Math.min(...messages.map(m => Math.min(m.eta, m.shown + 30000) - Date.now()))));
    return () => window.clearTimeout(timer);
  }, [messages]);

  if (!messages.length) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-[calc(10rem+env(safe-area-inset-bottom))] z-[150] sm:bottom-24 mx-auto max-h-[40dvh] max-w-md space-y-2 overflow-y-auto">
      {messages.map(m => (
        <div key={m.tag} className="flex items-center gap-3 rounded-2xl border border-blue-100 bg-white p-3 text-brand-dark-blue shadow-lg">
          <BellRing className="size-5 shrink-0" aria-hidden />
          <a className="flex-1 text-sm" href={m.url}><strong className="block">{m.title}</strong>{m.body}</a>
          <button type="button" aria-label="Uyarıyı kapat" className="p-2" onClick={() => setMessages(list => list.filter(x => x !== m))}><X className="size-5" /></button>
        </div>
      ))}
    </div>
  );
}
