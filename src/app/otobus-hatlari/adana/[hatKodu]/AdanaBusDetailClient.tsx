'use client';

import dynamic from 'next/dynamic';
import { Bus, Clock, Info, MapPin } from 'lucide-react';
import { useId, useState } from 'react';
import {
  BusRouteDaySelector, BusRouteInfoCards, BusRouteStopCard, BusRouteTabBar, BusRouteTimeGrid,
} from '@/components/bus/BusRouteDetailParts';
import { buildBusRouteTabs, type BusRouteTabId } from '@/components/bus/bus-route-tabs';
import type { AdanaBusDayGroup, AdanaBusDeparture, AdanaBusDetail, AdanaBusDirection } from '@/lib/adanaBus';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { formatDeparture } from '../../izmir/[hatKodu]/izmirSchedule';

const RouteMap = dynamic(() => import('./AdanaBusMap'), {
  ssr: false,
  loading: () => <p role="status" className="grid h-72 place-items-center rounded-xl bg-gray-100 text-sm text-gray-600">Harita hazırlanıyor…</p>,
});

const days: readonly { value: AdanaBusDayGroup; label: string }[] = [
  { value: 'weekday', label: 'Hafta içi' },
  { value: 'saturday', label: 'Cumartesi' },
  { value: 'sunday', label: 'Pazar' },
];
const noticeDate = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

function directionLabel(direction: AdanaBusDirection, index: number) {
  if (direction.name) return direction.name;
  const { origin, destination } = direction;
  return origin && destination && origin !== destination
    ? `${origin} → ${destination}`
    : destination || origin || `Yön ${index + 1}`;
}

function groupDepartures(departures: readonly AdanaBusDeparture[]) {
  const groups = new Map<string, { color?: string; note: string; times: string[] }>();
  for (const { time, note = '', color } of departures) {
    const key = `${color ?? ''}\n${note}`;
    const group = groups.get(key) ?? { color, note, times: [] };
    group.times.push(formatDeparture(time));
    groups.set(key, group);
  }
  return [...groups];
}

export default function AdanaBusDetailClient({ line, initialDay }: { line: AdanaBusDetail; initialDay: AdanaBusDayGroup }) {
  const directionInput = useId();
  const scheduleHeading = useId();
  const routeHeading = useId();
  const [tab, setTab] = useState<BusRouteTabId>('schedule');
  const [directionId, setDirectionId] = useState(line.directions[0]?.id);
  const [day, setDay] = useState(initialDay);

  const direction = line.directions.find(({ id }) => id === directionId);
  const stops = direction?.stops ?? [];
  const departures = direction?.schedules[day] ?? [];
  const groups = groupDepartures(departures);
  const notice = direction?.notice;
  const hasShape = (direction?.shape.length ?? 0) > 1;
  const headings = buildCityBusDetailHeadings('Adana', line.code);
  const tabs = buildBusRouteTabs({
    lineCode: line.code, stopCount: stops.length, hasWpContent: false, hasNearestStop: false, hasLive: false,
  });

  return (
    <div className="space-y-5">
      <BusRouteInfoCards items={[
        { label: 'Hat Kodu', value: line.code, icon: Bus },
        { label: 'Durak Sayısı', value: stops.length || '—', icon: MapPin },
        { label: 'Seçili Gün Seferi', value: departures.length || '—', icon: Clock },
        { label: 'Veri Kaynağı', value: 'Adana Büyükşehir Belediyesi', icon: Info, compact: true },
      ]} />
      <BusRouteTabBar tabs={tabs} activeTab={tab} stopCount={stops.length} onChange={setTab} />

      {direction && (
        <div className="max-w-xl">
          <label htmlFor={directionInput} className="mb-1.5 block text-xs font-medium text-gray-700">Güzergâh yönü</label>
          <select id={directionInput} value={direction.id} onChange={(event) => setDirectionId(event.target.value)}
            className="w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-soft-blue focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/20">
            {line.directions.map((option, index) => (
              <option key={option.id} value={option.id}>{directionLabel(option, index)}</option>
            ))}
          </select>
          <a href={`https://ulasimbilgi.adana.bel.tr/Otobusler/${encodeURIComponent(direction.id)}`}
            target="_blank" rel="noopener noreferrer"
            className="mt-2 inline-block text-xs font-medium text-brand-dark-blue underline underline-offset-2">
            Belediyede bu yönü aç
          </a>
        </div>
      )}
      {notice && (
        <aside className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          {notice.title && <p className="font-semibold">{notice.title}</p>}
          {notice.description && <p className="whitespace-pre-line">{notice.description}</p>}
          {(notice.startsAt || notice.endsAt) && (
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {notice.startsAt && <span>Duyuru başlangıcı <time dateTime={notice.startsAt}>{noticeDate.format(new Date(notice.startsAt))}</time></span>}
              {notice.endsAt && <span>Duyuru bitişi <time dateTime={notice.endsAt}>{noticeDate.format(new Date(notice.endsAt))}</time></span>}
            </p>
          )}
        </aside>
      )}

      <section hidden={tab !== 'schedule'} aria-labelledby={scheduleHeading} className="rounded-xl border border-gray-200 bg-white p-4">
        <h2 id={scheduleHeading} className="mb-3 text-lg font-semibold text-gray-900">{headings.schedule}</h2>
        {direction && <BusRouteDaySelector days={days} selected={day} onChange={setDay} />}
        {groups.length > 0 ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-gray-600">{departures.length} sefer</p>
            {groups.map(([key, { note, color, times }]) => (
              <div key={key}>
                {(note || color || groups.length > 1) && (
                  <h3 className="mb-2 flex items-start gap-2 text-sm font-medium text-gray-900">
                    {color && <span aria-hidden="true" className="mt-1 size-3 shrink-0 rounded-full border border-gray-500" style={{ backgroundColor: color }} />}
                    <span>{note || (color ? 'İşaretli seferler' : 'Genel seferler')}</span>
                  </h3>
                )}
                <BusRouteTimeGrid times={times} />
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-gray-600">
            {direction ? 'Bu yönde seçili gün için kalkış saati yayımlanmamış.' : 'Bu hat için planlı kalkış bilgisi yayımlanmamış.'}
          </p>
        )}
      </section>

      <section hidden={tab !== 'route'} aria-labelledby={routeHeading} className="space-y-4">
        <h2 id={routeHeading} className="text-lg font-semibold text-gray-900">{headings.route}</h2>
        {tab === 'route' && direction && (hasShape || stops.length > 0) && (
          <RouteMap direction={direction} alternate={direction.id !== line.directions[0]?.id} />
        )}
        {!hasShape && <p className="text-sm text-gray-600">Bu yön için güzergâh çizgisi yayımlanmamış.</p>}
        {stops.length > 0 ? (
          <ol>
            {stops.map(({ code, name, order }, index) => (
              <li key={`${order}-${code}`}>
                <BusRouteStopCard name={name} code={code} order={order}
                  first={index === 0} last={index === stops.length - 1} selected={false} passed={false} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-gray-600">Bu yön için sıralı durak bilgisi yayımlanmamış.</p>
        )}
      </section>
    </div>
  );
}
