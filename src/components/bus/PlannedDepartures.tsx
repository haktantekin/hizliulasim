'use client';

import { useEffect, useState } from 'react';
import { plannedTimes, serviceClock, upcoming } from '@/lib/plannedDepartures';

export function useServiceClock() {
  const [clock, setClock] = useState<ReturnType<typeof serviceClock> | null>(null);
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const now = Date.now();
      setClock(serviceClock(now));
      timer = window.setTimeout(update, 60_100 - now % 60_000);
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return clock;
}

export function PlannedDepartures({ times, previous, clock, label = 'İlk duraktan planlı kalkışlar' }: {
  times: readonly string[];
  previous?: readonly string[];
  clock: ReturnType<typeof serviceClock> | null;
  label?: string;
}) {
  const today = plannedTimes(times, previous);
  if (!today.length) return null;
  const next = clock && upcoming(today, clock.minute);
  const first = next?.[0];
  const wait = first && clock ? first.minute - clock.minute : null;
  const remaining = wait === null ? '' : wait === 0 ? 'Bu dakika' : wait < 60 ? wait + ' dk sonra'
    : Math.floor(wait / 60) + ' sa' + (wait % 60 ? ' ' + wait % 60 + ' dk' : '') + ' sonra';
  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-teal-950">
      <p className="text-xs font-semibold">{label}</p>
      <div className="my-1 flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
        {!next && <span className="text-sm">Saatler kontrol ediliyor…</span>}
        {next && !first && <strong className="text-sm">Bugün için başka planlı kalkış görünmüyor.</strong>}
        {first && (
          <>
            <strong data-schedule-visible="true" className="text-2xl">{first.time}</strong>
            <span className="rounded-lg bg-teal-800 px-2 py-1 text-xs font-semibold text-white">
              {remaining}
            </span>
            {next.slice(1).map(row => <span className="text-sm font-semibold" key={row.minute}>{row.time}</span>)}
          </>
        )}
      </div>
      <p className="text-xs">İlk {today[0].time} · Son {today.at(-1)?.time} · Türkiye saati</p>
      <p className="mt-1 text-xs text-teal-900">Özel günlerde saatler değişebilir.</p>
    </div>
  );
}
