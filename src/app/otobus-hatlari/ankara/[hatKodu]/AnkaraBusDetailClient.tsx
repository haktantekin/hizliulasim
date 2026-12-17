'use client';

import { Bus, ChevronDown, ChevronUp, CircleDot, Clock, Info, MapPin } from 'lucide-react';
import { useId, useState } from 'react';
import { PlannedDepartures, useServiceClock } from '@/components/bus/PlannedDepartures';
import { BusRouteDaySelector, BusRouteInfoCards, BusRouteStopCard, BusRouteTabBar, BusRouteTimeGrid } from '@/components/bus/BusRouteDetailParts';
import { buildBusRouteTabs, type BusRouteTabId } from '@/components/bus/bus-route-tabs';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { EGO_SERVICE_DAYS, type EgoBusDetail, type EgoStop } from '@/lib/egoBus';
import { egoDepartureGroups } from './egoDepartureGroups';
import AnkaraLiveBusPanel from './AnkaraLiveBusPanel';

const DAYS = EGO_SERVICE_DAYS.map((label, value) => ({ value, label: value === 0 ? 'Hafta İçi' : label }));
const INITIAL_DEPARTURES = 12;
const serviceIndex = { C: 0, I: 1, P: 2 } as const;

function AnkaraSchedule({ lineName, entries, clocks }: {
  lineName: string;
  entries: readonly string[];
  clocks: readonly string[];
}) {
  const [expanded, setExpanded] = useState(false);
  const onToggle = () => setExpanded(value => !value);
  const contentId = useId();
  if (!entries.length) {
    return <p className="py-8 text-center text-gray-500">Bu gün tipi için sefer bilgisi bulunamadı.</p>;
  }

  const displayEntries = (expanded ? entries : entries.slice(0, INITIAL_DEPARTURES)).map((entry) => {
    const match = /^(\d{1,2}:\d{2})(?:\s+(.+))?$/.exec(entry);
    return { time: match?.[1] ?? entry, note: match?.[2] === '-' ? undefined : match?.[2] };
  });
  const notes = new Map<string, string[]>();
  for (const { note, time } of displayEntries) {
    if (note) notes.set(note, [...(notes.get(note) ?? []), time]);
  }
  const canExpand = entries.length > INITIAL_DEPARTURES;
  const summary = (
    <span className="flex min-w-0 items-center gap-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft-blue text-white"><Clock aria-hidden="true" className="size-4" /></span>
      <span className="min-w-0 text-left">
        <span className="block break-words text-sm font-medium text-gray-900">{lineName}</span>
        <span className="block text-xs text-gray-500">{entries.length} sefer{clocks.length > 0 && ` • İlk: ${clocks[0]} - Son: ${clocks.at(-1)}`}</span>
      </span>
    </span>
  );

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      {canExpand ? (
        <button type="button" aria-expanded={expanded} aria-controls={contentId}
          onClick={onToggle} className="flex w-full items-center justify-between gap-3 p-4 transition-colors hover:bg-gray-50">
          {summary}
          {expanded ? <ChevronUp aria-hidden="true" className="size-5 shrink-0 text-gray-400" /> : <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-gray-400" />}
        </button>
      ) : <div className="p-4">{summary}</div>}
      <div id={contentId} className="px-4 pb-4">
        <BusRouteTimeGrid times={displayEntries.map(({ time }) => time)} />
        {notes.size > 0 && (
          <details className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600" open>
            <summary className="cursor-pointer font-medium text-gray-700">Sefer notları</summary>
            <ul className="mt-1.5 space-y-1">
              {[...notes].map(([note, times]) => <li key={note}><span className="font-mono">{times.join(', ')}</span> · {note}</li>)}
            </ul>
          </details>
        )}
        {canExpand && !expanded && (
          <noscript><p>{entries.slice(INITIAL_DEPARTURES).join(' · ')}</p></noscript>
        )}
        {canExpand && !expanded && (
          <button type="button" onClick={onToggle} className="mt-2 text-xs text-brand-soft-blue hover:underline">
            +{entries.length - INITIAL_DEPARTURES} sefer daha göster
          </button>
        )}
      </div>
    </div>
  );
}

function AnkaraStops({ stops }: { stops: readonly EgoStop[] }) {
  const stopInput = useId();
  const [boarding, setBoarding] = useState<number | null>(null);
  const [showPast, setShowPast] = useState(false);
  if (!stops.length) {
    return (
      <div className="py-8 text-center text-gray-500">
        <MapPin aria-hidden="true" className="mx-auto mb-2 size-10 text-gray-300" />
        <p>Bu hat için güzergah bilgisi bulunamadı.</p>
      </div>
    );
  }

  const start = showPast ? 0 : boarding ?? 0;
  const visibleStops = stops.slice(start);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-brand-soft-blue/20 bg-brand-light-blue/20 p-3">
        <label htmlFor={stopInput} className="mb-1.5 block text-xs font-medium text-gray-700">
          <CircleDot aria-hidden="true" className="mr-1 inline size-3.5 text-brand-soft-blue" /> Bulunduğunuz veya bineceğiniz durak
        </label>
        <select id={stopInput} value={boarding ?? ''} onChange={event => {
          setBoarding(event.target.value === '' ? null : Number(event.target.value));
          setShowPast(false);
        }} className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-brand-soft-blue focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/30">
          <option value="">Durak seçin (tüm durakları göster)</option>
          {stops.map(({ order, code, name }, index) => <option key={`${order}-${code}-${index}`} value={index}>{order}. {name} ({code})</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-500">
          {visibleStops.length} durak{start > 0 && <span className="ml-1 text-xs text-gray-500">({start} geçmiş durak gizlendi)</span>}
        </p>
        {boarding !== null && boarding > 0 && (
          <button type="button" aria-pressed={showPast} onClick={() => setShowPast(value => !value)}
            className="flex items-center gap-1 text-xs text-brand-soft-blue hover:underline">
            {showPast ? <ChevronUp aria-hidden="true" className="size-3.5" /> : <ChevronDown aria-hidden="true" className="size-3.5" />}
            {showPast ? 'Geçmiş durakları gizle' : 'Geçmiş durakları göster'}
          </button>
        )}
      </div>
      <ol>
        {visibleStops.map(({ name, code, order, address }, index) => (
          <li key={`${code}-${order}-${start + index}`}>
            <BusRouteStopCard name={name} code={code} detail={address === '-' ? undefined : address} order={order}
              first={index === 0} last={index === visibleStops.length - 1} selected={start + index === boarding}
              passed={boarding !== null && start + index < boarding} />
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function AnkaraBusDetailClient({ line }: { line: EgoBusDetail }) {
  const [tab, setTab] = useState<BusRouteTabId>('schedule');
  const firstDay = line.departures.findIndex(entries => entries.length > 0);
  const [selectedDay, setDay] = useState<number | null>(null);
  const clock = useServiceClock();
  const currentDay = clock ? serviceIndex[clock.day] : null;
  const day = selectedDay ?? currentDay ?? Math.max(0, firstDay);
  const headings = buildCityBusDetailHeadings('Ankara', line.code);
  const entries = line.departures[day];
  const groups = egoDepartureGroups(entries);
  const tabs = buildBusRouteTabs({ lineCode: line.code, stopCount: line.stops.length, hasWpContent: false, hasNearestStop: false });

  return (
    <div className="space-y-3 md:space-y-6">
      <BusRouteInfoCards items={[
        { label: 'Hat Kodu', value: line.code, icon: Bus },
        { label: 'Durak Sayısı', value: line.stops.length || '—', icon: MapPin },
        { label: 'Seçili Gün Seferi', value: entries.length || '—', icon: Clock },
        { label: 'Veri Kaynağı', value: 'EGO', icon: Info, compact: true },
      ]} />
      <BusRouteTabBar tabs={tabs} activeTab={tab} stopCount={line.stops.length} onChange={setTab} />
      <div>
        <section hidden={tab !== 'schedule'} aria-labelledby="ankara-departures-title" className="space-y-4">
          <div className="max-md:sr-only rounded-xl border border-blue-100 bg-blue-50/50 px-4 py-3">
            <h2 id="ankara-departures-title" className="text-sm font-medium text-brand-soft-blue">{headings.schedule}</h2>
          </div>
          {firstDay < 0 ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              {line.code} hattının kalkış saatleri mevcut tarifede yer almıyor. Durakları Güzergah sekmesinde,
              güncel hareket bilgilerini aşağıdaki EGO bağlantısında kontrol edebilirsiniz.
            </p>
          ) : (
            <>
              <BusRouteDaySelector days={DAYS} selected={day} onChange={value => setDay(value)} />
              {clock && day === currentDay && groups.map(({ label, times }) => times.length > 0 && (
                <PlannedDepartures key={label} label={label || 'EGO tarifesinde planlı kalkışlar'} times={times} clock={clock} />
              ))}
              {groups.map(group => (
                <AnkaraSchedule key={day + '-' + group.label} lineName={DAYS[day].label + ' · ' + (group.label || line.name)}
                  entries={group.entries} clocks={group.times} />
              ))}
              {line.scheduleNote && <p className="text-xs leading-5 text-gray-600">{line.scheduleNote}</p>}
              {DAYS.filter(option => option.value !== day && line.departures[option.value].length > 0).map(option => (
                <details key={option.value} className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
                  <summary className="cursor-pointer font-medium text-brand-dark-blue">{option.label} kalkış saatleri</summary>
                  <p className="mt-2 leading-7 text-gray-700">
                    {line.departures[option.value].map(entry => entry.replace(/ -$/u, '')).join(' · ')}
                  </p>
                </details>
              ))}
            </>
          )}
        </section>
        <section hidden={tab !== 'route'} aria-labelledby="ankara-route-title" className="space-y-4">
          <h2 id="ankara-route-title" className="text-lg font-semibold text-gray-900">{headings.route}</h2>
          <AnkaraStops stops={line.stops} />
        </section>
        {tab === 'live' && <AnkaraLiveBusPanel lineCode={line.code} stops={line.stops} />}
      </div>
    </div>
  );
}
