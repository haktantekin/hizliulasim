'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Accessibility, Baby, ChevronDown, ChevronLeft, ChevronRight, MapPinPlus, TriangleAlert } from 'lucide-react';
import { formatTransitDistance } from '@/lib/transit/distance';
import type { TransitItinerary } from '@/lib/transit/contracts';
import {
  inArea,
  sidewalkWarnings,
  walkWarnings,
  type AccessSnapshot,
  type WalkWarning,
  type WarningLayer,
} from '@/lib/transit/walk-access';
import type { useWalkElevation } from './WalkElevationPanel';
import { warningIcons } from './walk-warning-pin';
import { mobilityArea } from '@/lib/transit/mobility';

const url = '/terrain/istanbul-access-v2.json';
async function loadAccess({ signal }: { signal: AbortSignal }): Promise<AccessSnapshot> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error('Missing access data');
  const data: AccessSnapshot = await response.json();
  if (
    !Array.isArray(data.bbox) ||
    data.bbox.length !== 4 ||
    !Array.isArray(data.features) ||
    !data.features.length ||
    data.features.some(
      (o) =>
        !/^(node|way)\/[1-9]\d*$/.test(o?.osm) ||
        !Array.isArray(o?.points) ||
        !o.points.length ||
        !['steps', 'kerb'].includes(o.kind) ||
        !o.points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)),
    )
  )
    throw Error('Invalid access data');
  return data;
}

export function useAccessSnapshot(enabled: boolean) {
  return useQuery({
    queryKey: ['walk-access', url],
    queryFn: loadAccess,
    enabled,
    staleTime: Infinity,
    gcTime: 300_000,
    retry: false,
  });
}

export function useWalkAccess(
  { lines, profiles, loading }: ReturnType<typeof useWalkElevation>,
  interactive: boolean,
  selectedStep: number | null,
  verified = false,
) {
  const [choice, setChoice] = useState<WalkWarning>();
  const [requested, setRequested] = useState<WalkWarning>();
  const report = setRequested;
  const enabled = lines.some(({ line }) => inArea(line, mobilityArea));
  const query = useAccessSnapshot(enabled);
  const items = useMemo(
    () =>
      lines.flatMap(({ line, index, gaps }) => {
        const data = query.data && inArea(line, query.data.bbox) ? query.data : undefined;
        return [...walkWarnings(line, index, data, profiles.get(line)), ...sidewalkWarnings(line, index, gaps)]
          .sort((a, b) => a.meters - b.meters);
      }),
    [lines, profiles, query.data],
  );
  const selected = interactive && choice && items.includes(choice) ? choice : undefined;
  // Terrain and obstacle queries can rebuild the pins while a report is open.
  // Keep the form for the same gap only, never carry it over to another route.
  const reporting = requested?.gap ? items.find(item => item.gap === requested.gap) : undefined;
  const layer = useMemo<WarningLayer | undefined>(() => {
    if (!items.length) return;
    if (!interactive) return { items: items.filter((i) => selectedStep === null || i.step === selectedStep), report };
    return { items, selected, select: setChoice, report };
  }, [items, selected, interactive, selectedStep, report]);

  const partial = lines.some(({ line }) => !query.data || !inArea(line, query.data.bbox));
  const status =
    loading || query.isFetching
      ? 'Geçiş bilgileri yükleniyor…'
      : enabled && query.isError
        ? 'Merdiven ve bordür verisi yüklenemedi.'
        : partial
          ? 'Bazı bölümlerde merdiven ve bordür verisi yok.'
          : lines.some(({ line }) => !profiles.has(line))
            ? 'Eğim verisi eksik. Diğer engeller de eksik olabilir.'
            : items.length
              ? 'Kayıtlar eksik olabilir. Geçiş garantisi yok.'
              : verified
                ? 'Kontrol harita verilerine dayanır. Sahadaki koşullar değişebilir.'
                : 'Merdiven veya yüksek bordür kaydı yok. Geçiş uygunluğu bilinmiyor.';
  const checked = lines.filter(({ line }) => query.data && inArea(line, query.data.bbox) && profiles.has(line));
  return { layer, items, selected, setChoice, status, lines, enabled, reporting, report, checked,
    pending: loading || query.isFetching };
}

function Icon({ kind }: Pick<WalkWarning, 'kind'>) {
  return (
    <svg
      aria-hidden="true"
      className="size-4 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.3}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={warningIcons[kind].path} />
    </svg>
  );
}

export function WalkAccessPanel({ access, itinerary }: {
  access: ReturnType<typeof useWalkAccess>;
  itinerary?: TransitItinerary | null;
}) {
  if (!itinerary?.steps.some(step => step.kind === 'ride')) return <WalkWarnings access={access} />;
  const { items, checked, pending, selected, setChoice } = access;
  const obstacles = items.filter(i => i.kind !== 'sidewalk');
  const walks = itinerary.steps.flatMap((step, index) => {
    if (step.kind !== 'walk' || !step.distanceMeters) return [];
    const before = itinerary.steps.slice(0, index).reverse().find(s => s.kind === 'ride');
    const after = itinerary.steps.slice(index + 1).find(s => s.kind === 'ride');
    const label = before && after ? before.lineCode + ' → ' + after.lineCode + ' aktarması'
      : after ? after.board.name + ' durağına yürüyüş' : (before?.alight.name ?? 'İniş') + ' → Hedef';
    return [{ index, label, distance: step.distanceMeters, warnings: items.filter(i => i.step === index),
      covered: checked.some(c => c.index === index) }];
  });
  const summary = obstacles.length ? [...new Set(obstacles.map(i => i.title))].join(' · ')
    : pending ? 'Kontrol ediliyor…'
    : !walks.length || walks.some(w => !w.covered || w.warnings.length) ? 'Eksik geçiş bilgisi'
    : 'Yürüyüşte kayıtlı engel yok';
  return (
    <>
      <details className={`rounded-xl border px-2.5 text-xs ${obstacles.length
        ? 'border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100'
        : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'}`}>
        <summary className="cursor-pointer py-2 font-semibold">Erişilebilirlik · {summary}</summary>
        <ol className="grid gap-2 pb-2">
          {walks.map(w => (
            <li key={w.index}>
              <strong>{w.label} · {formatTransitDistance(w.distance)}</strong>
              {w.warnings.map((warning, i) => (
                <button key={i} type="button" className="block min-h-9 text-left underline underline-offset-2"
                  onClick={() => setChoice(warning)}>
                  {warning.title} · {warning.meters < 1 ? 'Yürüyüşün başında' : formatTransitDistance(warning.meters) + ' sonra'}
                </button>
              ))}
              {!w.covered && <p>{pending ? 'Kontrol ediliyor…' : 'Geçiş veya eğim bilgisi eksik.'}</p>}
              {w.covered && !w.warnings.length && <p>Kayıtlı merdiven, yüksek kaldırım veya dik eğim yok.</p>}
            </li>
          ))}
        </ol>
        <p className="pb-2">Araçlara biniş, istasyon içi geçişler ve asansörlerin çalışma durumu doğrulanmadı. Sahada ek engeller olabilir.</p>
      </details>
      {(selected || !items.length) && <WalkWarnings access={access} />}
    </>
  );
}

function WalkWarnings({ access }: { access: ReturnType<typeof useWalkAccess> }) {
  const { items, selected, setChoice, status, lines, enabled, report } = access;
  if (!lines.length) return null;
  const index = selected ? items.indexOf(selected) : -1;
  const href = 'https://www.openstreetmap.org/' + (selected?.osm ?? 'copyright');
  const credit = (
    <a className="shrink-0 underline underline-offset-2" href={href} target="_blank" rel="noopener noreferrer">
      © OpenStreetMap
    </a>
  );
  if (!items.length)
    return (
      <p role="status" className="text-[11px] leading-snug text-gray-600">
        {enabled ? status : 'Bu yürüyüşte merdiven ve bordür verisi yok.'}
      </p>
    );
  return (
    <div data-access-open={!!selected} className="rounded-xl border border-amber-200 bg-amber-50 text-amber-950">
      <button
        type="button"
        aria-expanded={!!selected}
        className="flex min-h-10 w-full items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold focus-visible:outline-2"
        onClick={() => setChoice(selected ? undefined : items.find(i => i.kind !== 'sidewalk') ?? items[0])}
      >
        <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
        <span className="mr-auto text-left">
          Geçiş uyarıları ({items.length})
        </span>
        {(['steps', 'kerb', 'steep', 'sidewalk'] as const).map((kind) => {
          const count = items.filter((i) => i.kind === kind).length;
          return count ? (
            <span
              key={kind}
              style={{ color: warningIcons[kind].color }}
              className="inline-flex items-center gap-0.5 rounded-md bg-white px-1 py-0.5"
            >
              <Icon kind={kind} />
              <span className="sr-only">{warningIcons[kind].name} </span>
              {count}
            </span>
          ) : null;
        })}
        <ChevronDown className={selected ? 'size-4 rotate-180' : 'size-4'} aria-hidden="true" />
      </button>
      {selected && (
        <div className="grid gap-1.5 px-2.5 pb-2.5 text-xs leading-snug">
          <div className="flex items-center gap-1.5 border-t border-amber-200 pt-1.5">
            <div aria-live="polite" aria-atomic="true" className="mr-auto min-w-0">
              <strong className="block text-[13px]">{selected.title}</strong>
              {lines.length > 1 && lines.findIndex((l) => l.index === selected.step) + 1 + '. yürüyüş · '}
              {selected.endMeters !== undefined
                ? Math.round(selected.meters) + '–' + Math.round(selected.endMeters) + ' m arası'
                : 'Başlangıçtan ' + formatTransitDistance(selected.meters)}
            </div>
            {items.length > 1 && (
              <>
                <button
                  type="button"
                  className="grid size-9 shrink-0 place-items-center rounded-lg border border-amber-300"
                  aria-label="Önceki uyarı"
                  onClick={() => setChoice(items[(index + items.length - 1) % items.length])}
                >
                  <ChevronLeft size={17} />
                </button>
                <span className="tabular-nums">
                  {index + 1}/{items.length}
                </span>
                <button
                  type="button"
                  className="grid size-9 shrink-0 place-items-center rounded-lg border border-amber-300"
                  aria-label="Sonraki uyarı"
                  onClick={() => setChoice(items[(index + 1) % items.length])}
                >
                  <ChevronRight size={17} />
                </button>
              </>
            )}
          </div>
          <p className="wrap-anywhere">{selected.detail}</p>
          {selected.gap && report && (
            <button type="button" aria-haspopup="dialog" onClick={() => report(selected)}
              className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white text-sm font-semibold text-brand-dark-blue hover:bg-amber-100 focus-visible:outline-2">
              <MapPinPlus size={17} aria-hidden /> Kaldırım ve rampa bildir
            </button>
          )}
          <ul className="grid gap-1 text-[11px]">
            <li className="flex items-center gap-1">
              <Baby size={15} aria-hidden="true" />
              Bebek arabası <strong className="ml-auto text-right">{selected.stroller}</strong>
            </li>
            <li className="flex items-center gap-1">
              <Accessibility size={15} aria-hidden="true" />
              Tekerlekli sandalye <strong className="ml-auto text-right">{selected.chair}</strong>
            </li>
          </ul>
          <p className="text-[10px]">
            {status} {credit}
          </p>
        </div>
      )}
    </div>
  );
}
