import Link from 'next/link';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { emitTransitActivity } from '@/lib/activityEvent';
import { scheduleDataLabel } from '@/lib/iett-static/presentation';
import type { BusRouteTab, BusRouteTabId } from './bus-route-tabs';

export function BusRouteInfoCards({ items }: {
  items: ReadonlyArray<{ label: string; value: ReactNode; icon: LucideIcon; compact?: boolean }>;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5 md:grid-cols-4 md:gap-3">
      {items.map(({ label, value, icon: Icon, compact }) => (
        <div key={label} className="rounded-xl bg-brand-light-blue/30 px-2 py-1.5 text-center md:p-4">
          <Icon aria-hidden="true" className="mx-auto mb-1 hidden h-5 w-5 text-brand-soft-blue md:block" />
          <div className="text-xs text-gray-500">{label}</div>
          <div className={`font-bold text-brand-soft-blue max-md:text-xs${compact ? ' text-sm' : ''}`}>{value}</div>
        </div>
      ))}
    </div>
  );
}

export function BusRouteTabBar({ tabs, activeTab, stopCount, onChange }: {
  tabs: readonly BusRouteTab[];
  activeTab: BusRouteTabId;
  stopCount: number;
  onChange: (tab: BusRouteTabId) => void;
}) {
  return (
    <div data-line-page className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 md:flex md:flex-wrap md:gap-0 md:rounded-none md:border-b md:border-gray-200 md:bg-transparent md:p-0" role="group" aria-label="Hat detayları">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-pressed={activeTab === tab.id}
          onClick={() => {
            onChange(tab.id);
            if (tab.id === 'schedule' && activeTab !== tab.id) emitTransitActivity('schedule');
          }}
          className={`flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border-b-2 px-1 py-2 text-xs font-semibold transition-colors max-md:odd:last:col-span-2 max-md:aria-pressed:bg-white max-md:aria-pressed:shadow-sm md:gap-1.5 md:rounded-none md:px-4 md:py-2.5 md:text-sm ${
            activeTab === tab.id ? 'border-brand-soft-blue text-brand-soft-blue' : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          {tab.label}
          {tab.id === 'schedule' && <span className="hidden md:inline rounded-full bg-blue-50 px-2 py-0.5 text-[11px] text-brand-soft-blue">{scheduleDataLabel}</span>}
          {tab.id === 'route' && stopCount > 0 && <span className="rounded-full bg-brand-soft-blue/10 px-1.5 py-0.5 text-xs text-brand-soft-blue">{stopCount}</span>}
          {tab.id === 'live' && <span className="hidden md:inline rounded-full bg-green-50 px-2 py-0.5 text-[11px] text-green-700">Canlı</span>}
        </button>
      ))}
    </div>
  );
}

export function BusRouteDaySelector<T extends number | string>({ days, selected, onChange }: {
  days: ReadonlyArray<{ value: T; label: string }>;
  selected: T;
  onChange: (day: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Sefer günü">
      {days.map(({ value, label }) => (
        <button key={value} type="button" aria-pressed={selected === value}
          onClick={() => {
            onChange(value);
            if (selected !== value) emitTransitActivity('schedule');
          }}
          className={`min-h-11 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
            selected === value ? 'bg-brand-soft-blue text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
          }`}>
          {label}
        </button>
      ))}
    </div>
  );
}

type BusRouteTimeCell = string | { time: string; footnote?: { number: number; id: string } };

export function BusRouteTimeGrid({ times }: { times: readonly BusRouteTimeCell[] }) {
  return (
    <div data-schedule-visible={times.length > 0} className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10">
      {times.map((cell, index) => {
        const { time, footnote } = typeof cell === 'string' ? { time: cell } : cell;
        return (
          <div key={`${time}-${index}`} aria-describedby={footnote?.id}
            className="break-words rounded bg-gray-50 px-2 py-1.5 text-center font-mono text-sm text-gray-700">
            {footnote ? <><span>{time}</span><sup className="ml-0.5 text-[10px] font-semibold text-brand-soft-blue">{footnote.number}</sup></> : time}
          </div>
        );
      })}
    </div>
  );
}

export function BusRouteStopCard({ code, name, detail, order, href, first, last, selected, passed }: {
  code?: string;
  name: string;
  detail?: string;
  order: number;
  href?: string;
  first: boolean;
  last: boolean;
  selected: boolean;
  passed: boolean;
}) {
  const cardClass = `block rounded-lg border p-3 transition-all ${selected
    ? 'border-brand-orange/30 bg-orange-50 shadow-sm'
    : 'border-gray-100 bg-white group-hover:border-brand-soft-blue/30 group-hover:shadow-sm'}`;
  const info = (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className={`break-words text-sm font-medium transition-colors ${selected ? 'text-brand-orange' : 'text-gray-900 group-hover:text-brand-soft-blue'}`}>{name}</div>
        {(code || detail) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-500">
            {code && <span className="font-mono">{code}</span>}
            {code && detail && <span aria-hidden="true">•</span>}
            {detail && <span>{detail}</span>}
          </div>
        )}
        {selected && <span className="mt-1.5 inline-block text-xs font-medium text-brand-orange">📍 Bulunduğunuz durak</span>}
      </div>
      <div className="shrink-0 font-mono text-xs text-gray-400">{order}</div>
    </div>
  );

  return (
    <div className={`group flex gap-3${passed ? ' opacity-40' : ''}`}>
      <div aria-hidden="true" className="flex w-6 shrink-0 flex-col items-center">
        <div className={`w-0.5 flex-1 ${first ? 'bg-transparent' : passed ? 'bg-gray-100' : 'bg-gray-200'}`} />
        <div className={`shrink-0 rounded-full border-2 ${selected ? 'h-4 w-4 border-brand-orange bg-brand-orange'
          : first || last ? 'h-3 w-3 border-brand-soft-blue bg-brand-soft-blue'
            : 'h-3 w-3 border-gray-300 bg-white group-hover:border-brand-soft-blue'}`} />
        <div className={`w-0.5 flex-1 ${last ? 'bg-transparent' : passed ? 'bg-gray-100' : 'bg-gray-200'}`} />
      </div>
      <div className={`min-w-0 flex-1${last ? '' : ' pb-3'}`}>
        {href ? <Link href={href} prefetch={false} className={cardClass}>{info}</Link> : <div className={cardClass}>{info}</div>}
      </div>
    </div>
  );
}
