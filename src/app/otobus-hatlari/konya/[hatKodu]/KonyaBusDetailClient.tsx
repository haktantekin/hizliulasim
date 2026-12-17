'use client';

import dynamic from 'next/dynamic';
import { Bus, Clock, Info, MapPin } from 'lucide-react';
import { useId, useState } from 'react';
import { PlannedDepartures, useServiceClock } from '@/components/bus/PlannedDepartures';
import { BusRouteInfoCards, BusRouteStopCard, BusRouteTabBar, BusRouteTimeGrid } from '@/components/bus/BusRouteDetailParts';
import { buildBusRouteTabs, type BusRouteTabId } from '@/components/bus/bus-route-tabs';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import type { EshotDirection } from '@/lib/eshotBus';
import type { KonyaBusDetail } from '@/lib/konyaBus';
import { formatDeparture, priorServiceTimes, izmirSchedule as selectServiceDate } from '../../izmir/[hatKodu]/izmirSchedule';

const RouteMap = dynamic(() => import('./KonyaBusMap'), {
  ssr: false,
  loading: () => <p role="status" className="grid h-72 place-items-center rounded-xl bg-gray-100 text-sm text-gray-600">Harita hazırlanıyor…</p>,
});

const PREVIEW_SIZE = 24;
const serviceDateFormatter = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});
const selectStyle = 'min-h-11 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-base md:text-sm text-gray-900 focus:border-brand-soft-blue focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/20';

function directionLabel(direction: EshotDirection, index: number) {
  const origin = direction.origin || direction.stops[0]?.name;
  const destination = direction.destination || direction.stops.at(-1)?.name;
  const route = origin && destination && origin !== destination ? `${origin} → ${destination}` : destination || origin;
  const directionCode = direction.id.split('-', 1)[0];
  const label = directionCode === '0' ? 'Gidiş' : directionCode === '1' ? 'Dönüş' : `Yön ${index + 1}`;
  return route ? `${label} · ${route}` : label;
}

export default function KonyaBusDetailClient({ line, today: initialDate }: { line: KonyaBusDetail; today: string }) {
  const clock = useServiceClock();
  const today = clock?.date ?? initialDate;
  const directionInput = useId();
  const dateInput = useId();
  const scheduleContent = useId();
  const [tab, setTab] = useState<BusRouteTabId>('schedule');
  const [requestedDirection, setDirectionId] = useState<string | null>(null);
  const [requestedDate, setServiceDate] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const calendar = selectServiceDate(line.directions, today);
  const directionId = requestedDirection ?? calendar.directionId;
  const serviceDate = requestedDate && calendar.options.includes(requestedDate) ? requestedDate : calendar.date;
  const direction = line.directions.find(({ id }) => id === directionId) ?? line.directions[0];
  const stops = direction?.stops ?? [];
  const times = direction?.departures[serviceDate] ?? [];
  const dateLabel = serviceDateFormatter.format(new Date(`${serviceDate}T00:00:00Z`));
  const headings = buildCityBusDetailHeadings('Konya', line.code);
  const tabs = buildBusRouteTabs({
    lineCode: line.code, stopCount: stops.length, hasWpContent: false, hasNearestStop: false, hasLive: false,
  });

  function changeDirection(value: string) {
    setDirectionId(value);
    setExpanded(false);
  }

  function changeDay(value: string) {
    setServiceDate(value);
    setExpanded(false);
  }

  return (
    <div className="space-y-3 md:space-y-5">
      <BusRouteInfoCards items={[
        { label: 'Hat Kodu', value: line.code, icon: Bus },
        { label: 'Durak Sayısı', value: stops.length || '—', icon: MapPin },
        { label: 'Seçili Gün Seferi', value: times.length || '—', icon: Clock },
        { label: 'Veri Kaynağı', value: 'Konya Büyükşehir Belediyesi', icon: Info, compact: true },
      ]} />
      <BusRouteTabBar tabs={tabs} activeTab={tab} stopCount={stops.length} onChange={setTab} />

      {direction && (
        <div className="grid grid-cols-1 gap-3 sm:max-w-2xl sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={directionInput} className="mb-1.5 block text-xs font-medium text-gray-700">Güzergâh yönü</label>
            <select id={directionInput} className={selectStyle} value={direction.id} onChange={(event) => changeDirection(event.target.value)}>
              {line.directions.map((option, index) => (
                <option key={option.id} value={option.id}>{directionLabel(option, index)}</option>
              ))}
            </select>
          </div>
          {tab === 'schedule' && (
            <div className="min-w-0">
              <label htmlFor={dateInput} className="mb-1.5 block text-xs font-medium text-gray-700">Sefer tarihi</label>
              <select id={dateInput} className={selectStyle} value={serviceDate} onChange={(event) => changeDay(event.target.value)}>
                {calendar.options.map((date) => (
                  <option key={date} value={date}>
                    {date === today ? 'Bugün · ' : ''}{serviceDateFormatter.format(new Date(`${date}T00:00:00Z`))}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      <section hidden={tab !== 'schedule'} aria-labelledby="konya-departures-title" className="rounded-xl border border-gray-200 bg-white p-4">
        <h2 id="konya-departures-title" className="max-md:sr-only md:mb-3 text-lg font-semibold text-gray-900">{headings.schedule}</h2>
        {calendar.date > today && serviceDate === calendar.date && (
          <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
            Bugün için tarifede kalkış görünmüyor. İlk planlı sefer günü {dateLabel}.
          </p>
        )}
        {times.length > 0 ? (
          <>
            <p className="mb-3 text-sm text-gray-600"><time dateTime={serviceDate}>{dateLabel}</time> · {times.length} sefer</p>
            {clock && serviceDate === clock.date && (
              <div className="mb-3">
                <PlannedDepartures times={times} previous={priorServiceTimes(direction, serviceDate)} clock={clock} />
              </div>
            )}
            <div id={scheduleContent}>
              <BusRouteTimeGrid times={(expanded ? times : times.slice(0, PREVIEW_SIZE)).map(formatDeparture)} />
            </div>
            {times.length > PREVIEW_SIZE && !expanded && (
              <noscript><p>{times.slice(PREVIEW_SIZE).map(formatDeparture).join(' · ')}</p></noscript>
            )}
            {times.length > PREVIEW_SIZE && (
              <button type="button" aria-expanded={expanded} aria-controls={scheduleContent}
                onClick={() => setExpanded((value) => !value)} className="mt-3 text-sm font-medium text-brand-soft-blue hover:underline">
                {expanded ? 'İlk seferleri göster' : `+${times.length - PREVIEW_SIZE} sefer daha göster`}
              </button>
            )}
          </>
        ) : (
          <p className="text-sm text-gray-600">
            {direction ? `${dateLabel} için seçilen yönde planlı kalkış bilgisi bulunamadı.` : 'GTFS paketinde bu hat için planlı kalkış kaydı bulunamadı.'}
          </p>
        )}
        {line.directions.map((other, index) => other.id !== direction?.id && other.departures[serviceDate]?.length > 0 && (
          <details key={other.id} className="mt-4 rounded-lg bg-gray-50 p-3 text-sm">
            <summary className="cursor-pointer font-medium text-brand-dark-blue">{directionLabel(other, index)} · {dateLabel}</summary>
            <p className="mt-2 leading-7 text-gray-700">{other.departures[serviceDate].map(formatDeparture).join(' · ')}</p>
          </details>
        ))}
      </section>

      <section hidden={tab !== 'route'} aria-labelledby="konya-route-title" className="space-y-4">
        <h2 id="konya-route-title" className="text-lg font-semibold text-gray-900">{headings.route}</h2>
        {tab === 'route' && direction && (direction.shape.length > 1 || stops.length > 0) && <RouteMap direction={direction} />}
        {direction?.sharedShape && direction.shape.length > 1 && (
          <p className="text-sm text-gray-600">Harita, GTFS’te yayımlanan ortak güzergâhı gösterir.</p>
        )}
        {stops.length > 0 ? (
          <ol>
            {stops.map(({ code, name, order }, index) => (
              <li key={`${order}-${code}-${index}`}>
                <BusRouteStopCard name={name} code={code} order={order}
                  first={index === 0} last={index === stops.length - 1} selected={false} passed={false} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-gray-600">
            {direction ? 'Bu yön için sıralı durak bilgisi bulunamadı.' : 'GTFS paketinde bu hat için güzergâh ve sıralı durak kaydı bulunamadı.'}
          </p>
        )}
      </section>
    </div>
  );
}
