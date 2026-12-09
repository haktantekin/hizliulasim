'use client';

import dynamic from 'next/dynamic';
import { Bus, Clock, Info, MapPin } from 'lucide-react';
import { useId, useState } from 'react';
import { BusRouteInfoCards, BusRouteStopCard, BusRouteTabBar, BusRouteTimeGrid } from '@/components/bus/BusRouteDetailParts';
import { buildBusRouteTabs, type BusRouteTab, type BusRouteTabId } from '@/components/bus/bus-route-tabs';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import type { EshotBusDetail } from '@/lib/eshotBus';
import IzmirLiveBusPanel from './IzmirLiveBusPanel';

const RouteMap = dynamic(() => import('./IzmirBusMap'), {
  ssr: false,
  loading: () => <p role="status" className="grid h-72 place-items-center rounded-xl bg-gray-100 text-sm text-gray-600">Harita hazırlanıyor…</p>,
});

type Direction = EshotBusDetail['directions'][number];
const EMPTY_TIMES: readonly string[] = [];
const PREVIEW_SIZE = 24;
const serviceDateLabel = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const selectStyle = 'w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-soft-blue focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/20';

function directionLabel(direction: Direction, index: number) {
  const origin = direction.origin || direction.stops[0]?.name;
  const destination = direction.destination || direction.stops.at(-1)?.name;
  const route = origin && destination && origin !== destination ? `${origin} → ${destination}` : destination || origin;
  const directionCode = direction.id.split('-', 1)[0];
  const label = directionCode === '0' ? 'Gidiş' : directionCode === '1' ? 'Dönüş' : `Yön ${index + 1}`;
  return route ? `${label} · ${route}` : label;
}

function formatDeparture(value: string) {
  const [hours, minutes] = value.split(':');
  const hour = Number(hours);
  const clock = `${String(hour % 24).padStart(2, '0')}:${minutes}`;
  const dayOffset = Math.floor(hour / 24);
  return dayOffset ? `${clock} (+${dayOffset} gün)` : clock;
}

export default function IzmirBusDetailClient({ line, today }: { line: EshotBusDetail; today: string }) {
  const directionInput = useId();
  const dateInput = useId();
  const scheduleContent = useId();
  const [tab, setTab] = useState<BusRouteTabId>('schedule');
  const [directionId, setDirectionId] = useState(line.directions[0]?.id ?? '');
  const [serviceDate, setServiceDate] = useState(today);
  const [expanded, setExpanded] = useState(false);

  const headings = buildCityBusDetailHeadings('İzmir', line.code);
  const direction = line.directions.find(({ id }) => id === directionId) ?? line.directions[0];
  const stops = direction?.stops ?? [];
  const times = direction?.departures[serviceDate] ?? EMPTY_TIMES;
  const upcomingDates = new Set([today]);
  for (const { departures } of line.directions) {
    Object.keys(departures).filter((date) => date >= today).forEach((date) => upcomingDates.add(date));
  }
  const dates = [...upcomingDates].sort();
  const tabs: BusRouteTab[] = [
    ...buildBusRouteTabs({ lineCode: line.code, stopCount: stops.length, hasWpContent: false, hasNearestStop: false, hasLive: false }),
    { id: 'live', label: 'Canlı Araçlar' },
  ];

  function changeDirection(value: string) {
    setDirectionId(value);
    setExpanded(false);
  }

  function changeDay(value: string) {
    setServiceDate(value);
    setExpanded(false);
  }

  return (
    <div className="space-y-5">
      <BusRouteInfoCards items={[
        { label: 'Hat Kodu', value: line.code, icon: Bus },
        { label: 'Durak Sayısı', value: stops.length || '—', icon: MapPin },
        { label: 'Seçili Gün Seferi', value: times.length, icon: Clock },
        { label: 'Veri Kaynağı', value: 'ESHOT', icon: Info, compact: true },
      ]} />
      <BusRouteTabBar tabs={tabs} activeTab={tab} stopCount={stops.length} onChange={setTab} />

      {tab !== 'live' && direction && (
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
                {dates.map((date) => (
                  <option key={date} value={date}>
                    {date === today ? 'Bugün · ' : ''}{serviceDateLabel.format(new Date(`${date}T00:00:00Z`))}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      <div>
        <section hidden={tab !== 'schedule'} aria-labelledby="izmir-departures-title" className="rounded-xl border border-gray-200 bg-white p-4">
          <h2 id="izmir-departures-title" className="mb-3 text-lg font-semibold text-gray-900">{headings.schedule}</h2>
          {times.length > 0 ? (
            <>
              <p className="mb-3 text-sm text-gray-600">{times.length} sefer</p>
              <div id={scheduleContent}>
                <BusRouteTimeGrid times={(expanded ? times : times.slice(0, PREVIEW_SIZE)).map(formatDeparture)} />
              </div>
              {times.length > PREVIEW_SIZE && (
                <button type="button" aria-expanded={expanded} aria-controls={scheduleContent}
                  onClick={() => setExpanded((value) => !value)} className="mt-3 text-sm font-medium text-brand-soft-blue hover:underline">
                  {expanded ? 'İlk seferleri göster' : `+${times.length - PREVIEW_SIZE} sefer daha göster`}
                </button>
              )}
            </>
          ) : <p className="text-sm text-gray-600">Seçilen tarih ve yön için planlı kalkış bilgisi bulunamadı.</p>}
        </section>

        <section hidden={tab !== 'route'} aria-labelledby="izmir-route-title" className="space-y-4">
          <h2 id="izmir-route-title" className="text-lg font-semibold text-gray-900">{headings.route}</h2>
          {tab === 'route' && direction && (direction.shape.length > 1 || stops.length > 0) && <RouteMap directions={[direction]} />}
          {stops.length > 0 ? (
            <ol>
              {stops.map(({ code, name, order }, index) => (
                <li key={`${order}-${code}-${index}`}>
                  <BusRouteStopCard name={name} code={code} order={order}
                    first={index === 0} last={index === stops.length - 1} selected={false} passed={false} />
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-gray-600">Bu yön için sıralı durak bilgisi bulunamadı.</p>}
        </section>

        {tab === 'live' && <IzmirLiveBusPanel line={line} />}
      </div>
    </div>
  );
}
