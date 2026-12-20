import { MapPin } from 'lucide-react';
import { useId, useState } from 'react';
import { BusRouteDaySelector, BusRouteTimeGrid } from '@/components/bus/BusRouteDetailParts';
import type { EskisehirBusDetail, EskisehirBusDirection, EskisehirMapRoute } from '@/lib/eskisehirBus';
import { scheduleDataLabel } from '@/lib/iett-static/presentation';
import { slugify } from '@/lib/slugify';

type Departure = EskisehirBusDirection['schedules'][number]['departures'][number];

const dateFormatter = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'UTC' });

function directionTitle(direction: EskisehirBusDirection) {
  if (/(?:^|-)(?:yonu|gidis|donus)(?:-|$)/.test(slugify(direction.name))) return direction.name;
  return `${direction.id === 'outbound' ? 'Gidiş' : 'Dönüş'} · ${direction.name}`;
}

function ScheduleCard({ title, direction, departures, openRoute }: {
  title: string;
  direction: EskisehirBusDirection['id'];
  departures: Departure[];
  openRoute?: () => void;
}) {
  const groupId = useId();
  const notes = [...new Set(departures.flatMap(({ note }) => note ? [note] : []))];
  const noteId = (index: number) => `${groupId}-not-${index + 1}`;
  const times = departures.map(({ time, note }) => {
    if (!note) return time;
    const index = notes.indexOf(note);
    return { time, footnote: { number: index + 1, id: noteId(index) } };
  });
  const isOutbound = direction === 'outbound';

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="flex items-center gap-3 p-4">
        <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${isOutbound ? 'bg-brand-soft-blue' : 'bg-brand-green'}`}>
          {isOutbound ? 'G' : 'D'}
        </span>
        <div className="min-w-0">
          <h3 className="break-words text-sm font-medium text-gray-900">{title}</h3>
          {departures.length ? (
            <p className="text-xs text-gray-500">{departures.length} sefer · İlk {departures[0].time} · Son {departures.at(-1)?.time}</p>
          ) : <p className="text-xs text-gray-500">Bu yönde seçili gün için kalkış saati yayımlanmamış.</p>}
        </div>
      </div>
      {departures.length > 0 && (
        <div className="px-4 pb-4">
          <BusRouteTimeGrid times={times} />
          {notes.length > 0 && (
            <ol aria-label="Kalkış notları" className="mt-3 list-decimal space-y-1 pl-5 text-xs text-gray-600">
              {notes.map((note, index) => <li key={note} id={noteId(index)}>{note}</li>)}
            </ol>
          )}
          {openRoute && (
            <button type="button" onClick={openRoute}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand-light-blue/30 px-3 py-2 text-sm font-medium text-brand-soft-blue hover:bg-brand-light-blue/60">
              <MapPin aria-hidden="true" className="h-4 w-4" />
              Bu güzergâhı aç
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function EskisehirBusSchedule({ line, routes, onOpenRoute }: {
  line: EskisehirBusDetail;
  routes: readonly EskisehirMapRoute[];
  onOpenRoute: (routeId: string) => void;
}) {
  const days = [...new Set(line.directions.flatMap(({ schedules }) => schedules.map(({ label }) => label)))];
  const [selectedDay, setSelectedDay] = useState(days[0]);
  const day = days.includes(selectedDay) ? selectedDay : days[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-100 bg-blue-50/50 px-4 py-3">
        <span className="text-sm font-medium text-brand-soft-blue">{scheduleDataLabel} sefer saatleri</span>
        {line.updatedAt && (
          <p className="text-xs text-gray-500">Belediye tarife güncellemesi <time dateTime={line.updatedAt}>{dateFormatter.format(new Date(`${line.updatedAt}T00:00:00Z`))}</time></p>
        )}
      </div>

      {days.length > 1 && (
        <BusRouteDaySelector days={days.map((value) => ({ value, label: value }))} selected={day} onChange={setSelectedDay} />
      )}

      {line.directions.length === 0 && <p className="py-8 text-center text-gray-500">Bu hat için sefer bilgisi yayımlanmamış.</p>}
      {line.directions.map((direction) => {
        const departures = direction.schedules.filter(({ label }) => label === day).flatMap(({ departures }) => departures);
        const branch = routes.find(({ direction: id, variant }) => id === direction.id && variant === 'Eşenkara');
        const mainRoute = routes.find(route => route.direction === direction.id && route !== branch);
        const esenkara = branch ? departures.filter(({ note }) => slugify(note ?? '').split('-').includes('esenkara')) : [];
        const regular = departures.filter((departure) => !esenkara.includes(departure));

        return (
          <div key={direction.id} className="space-y-4">
            {(regular.length > 0 || esenkara.length === 0) && (
              <ScheduleCard title={directionTitle(direction)} direction={direction.id} departures={regular}
                openRoute={mainRoute ? () => onOpenRoute(mainRoute.id) : undefined} />
            )}
            {branch && esenkara.length > 0 && (
              <ScheduleCard title={`${direction.id === 'outbound' ? 'Gidiş' : 'Dönüş'} · Eşenkara seferleri`}
                direction={direction.id} departures={esenkara} openRoute={() => onOpenRoute(branch.id)} />
            )}
          </div>
        );
      })}

      {line.notes.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <h3 className="font-semibold">Hat notları</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {line.notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
