'use client';

import { useState } from 'react';
import type { TrainSchedule } from '@/lib/trainSchedules';
import { PlannedDepartures, useServiceClock } from '@/components/bus/PlannedDepartures';

export default function TrainDepartures({ groups }: { groups: TrainSchedule[] }) {
  const clock = useServiceClock();
  const [selected, setSelected] = useState('');
  const active = groups.find(g => g.id === selected) ?? groups[0];
  if (!active) return null;
  return (
    <section aria-label="Tren kalkışları" className="mb-3">
      <div className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Tren yönü">
        {groups.map(g => (
          <button key={g.id} type="button" aria-pressed={active.id === g.id}
            onClick={() => setSelected(g.id)}
            className="min-h-11 rounded-lg px-1 py-1 text-xs font-semibold text-brand-dark-blue aria-pressed:bg-brand-dark-blue aria-pressed:text-white sm:text-sm">
            {g.label}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        <PlannedDepartures times={active.times} clock={clock} label={active.label + ' · Planlı kalkışlar'} />
      </div>
      <a href={'#' + active.id} className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-4">
        Bu yöndeki tüm saatler
      </a>
    </section>
  );
}
