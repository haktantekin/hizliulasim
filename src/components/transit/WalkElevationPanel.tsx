'use client';

import { useMemo, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, ChevronDown, Mountain } from 'lucide-react';
import type { Coordinate, TransitItinerary } from '@/lib/transit/contracts';
import { formatTransitDistance } from '@/lib/transit/distance';
import { profileWalk, slopeBands, type WalkElevation } from '@/lib/transit/walk-elevation';
import { hasTerrain, terrainBlocks, terrainPath, terrainSampler, terrainView } from '@/lib/transit/walk-terrain';

async function readTerrain(block: number, signal: AbortSignal) {
  const response = await fetch(terrainPath(block), { signal });
  if (!response.ok || !response.body) throw Error('Terrain unavailable');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return terrainView(new Uint8Array(await new Response(stream).arrayBuffer()));
}

export function useWalkElevation(itinerary: TransitItinerary | null) {
  const lines = useMemo(() => itinerary?.steps.flatMap((step, i) => {
    if (step.kind !== 'walk' || step.geometryQuality !== 'exact' || step.geometry.length < 2) return [];
    const line = step.geometry;
    const covered = step.distanceMeters >= 60 && step.distanceMeters <= 30000 && line.every(hasTerrain);
    return [{ line, index: i, covered, gaps: step.mobility?.sidewalkGaps }];
  }) ?? [], [itinerary]);
  const blocks = useMemo(() => terrainBlocks(lines.filter(s => s.covered).map(s => s.line)), [lines]);
  const terrain = useQueries({
    queries: blocks.map(block => ({
      queryKey: ['walk-terrain', terrainPath(block)],
      queryFn: ({ signal }: { signal: AbortSignal }) => readTerrain(block, signal),
      staleTime: Infinity, gcTime: 300_000, retry: false,
    })),
    combine: results => ({
      tiles: results.map(result => result.data),
      loading: results.some(result => result.isFetching),
    }),
  });
  const profiles = useMemo(() => {
    const result = new Map<Coordinate[], WalkElevation>();
    const sample = terrainSampler(block => terrain.tiles[blocks.indexOf(block)]);
    for (const { line, covered } of lines) {
      if (!covered) continue;
      const profile = profileWalk(line, sample);
      if (profile) result.set(line, profile);
    }
    return result;
  }, [lines, blocks, terrain.tiles]);
  return { lines, profiles, loading: terrain.loading };
}

const meters = (n: number) => Math.round(n) + ' m';
const percent = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

function ElevationChart({ profile }: { profile: WalkElevation }) {
  const { samples, intervals, length } = profile;
  const [cursor, setCursor] = useState<number | null>(null);
  const index = Math.min(cursor ?? 0, samples.length - 1);
  const selected = samples[index];
  const { grade, color } = intervals[Math.min(index, intervals.length - 1)];
  const readout = formatTransitDistance(selected.meters) + ' · ' + meters(selected.altitude) + ' rakım · '
    + (Math.abs(grade) < 0.5 ? 'Düz' : '%' + percent.format(Math.abs(grade)) + (grade > 0 ? ' çıkış' : ' iniş'));
  const chart = useMemo(() => {
    const elevations = samples.map(p => p.altitude);
    const min = Math.floor(Math.min(...elevations));
    const max = Math.max(min + 5, Math.ceil(Math.max(...elevations)));
    const coords = samples.map(p => [Number((300 * p.meters / length).toFixed(2)),
      Number((52 - 46 * (p.altitude - min) / (max - min)).toFixed(2))]);
    const lines: { color: string; path: string }[] = [];
    intervals.forEach((item, i) => {
      if (lines.at(-1)?.color !== item.color) lines.push({ color: item.color, path: 'M' + coords[i] });
      lines.at(-1)!.path += ' L' + coords[i + 1];
    });
    return { coords, min, max, lines, fill: 'M0,55 L' + coords.join(' L') + ' L300,55 Z' };
  }, [samples, intervals, length]);
  const [x, y] = chart.coords[index];
  return (
    <div className="grid gap-1.5 px-2.5 pb-2.5 text-[11px] leading-tight text-gray-600 tabular-nums">
      <div className="flex items-center justify-between gap-1">
        {cursor === null ? <><span>Tahmini eğim</span><span>{formatTransitDistance(length)} yürüyüş</span></>
          : <span className="font-semibold text-brand-dark-blue">{readout}</span>}
      </div>
      <div className="flex gap-2">
        <div className="flex shrink-0 flex-col justify-between py-0.5 text-right">
          <span>{meters(chart.max)}</span><span>{meters(chart.min)}</span>
        </div>
        <div className="relative h-14 min-w-0 flex-1">
          <svg viewBox="0 0 300 56" preserveAspectRatio="none" aria-hidden="true" className="size-full overflow-visible">
            <path d="M0,6 H300 M0,29 H300 M0,52 H300" stroke="currentColor" strokeOpacity=".2" strokeDasharray="3 4" />
            <path d={chart.fill} fill="currentColor" fillOpacity=".08" />
            {chart.lines.map((line, i) => <path key={i} d={line.path} fill="none" stroke={line.color}
              strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} vectorEffect="non-scaling-stroke" />)}
            {cursor !== null && <>
              <path d={'M' + x + ',0 V55'} stroke="currentColor" strokeDasharray="3 2" />
              <circle cx={x} cy={y} r="4" stroke="white" strokeWidth={2} fill={color} />
            </>}
          </svg>
          <input type="range" min={0} max={samples.length - 1} value={index} aria-label="Yürüyüş mesafesine göre rakım ve eğim"
            aria-valuetext={readout} className="peer absolute inset-0 size-full cursor-crosshair opacity-0"
            onFocus={() => setCursor(index)} onBlur={() => setCursor(null)}
            onChange={e => setCursor(e.currentTarget.valueAsNumber)}
            onPointerMove={e => {
              if (e.pointerType !== 'mouse' || e.buttons) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setCursor(Math.max(0, Math.round((e.clientX - rect.left) / rect.width * (samples.length - 1))));
            }}
            onPointerLeave={e => { if (e.pointerType === 'mouse' && !e.currentTarget.matches(':focus-visible')) setCursor(null); }} />
          <div className="pointer-events-none absolute inset-0 rounded peer-focus-visible:ring-2 peer-focus-visible:ring-brand-soft-blue" />
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-1 font-medium" aria-label="Eğim aralıkları">
        {slopeBands.map(({ label, color }) => (
          <span key={label} className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="h-1.5 w-3 rounded-full" style={{ backgroundColor: color }} />{label}
          </span>
        ))}
      </div>
      <p className="text-[10px]">
        <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank"
          rel="noopener noreferrer" className="underline underline-offset-2">Mapzen Terrain</a>
        {' · '}Kaldırım eğimi arazi tahmininden farklı olabilir.
      </p>
    </div>
  );
}

export function WalkElevationPanel({ elevation, selectedStep, walkingOnly, compact = false }: {
  elevation: ReturnType<typeof useWalkElevation>; selectedStep: number | null; walkingOnly: boolean; compact?: boolean;
}) {
  const { lines, profiles, loading } = elevation;
  // On a short phone keep the map, warnings and journey start visible together.
  const [expanded, setExpanded] = useState(() => walkingOnly && !compact &&
    (typeof window === 'undefined' || !window.matchMedia('(max-width: 767px) and (max-height: 705px)').matches));
  const [choice, setChoice] = useState<{ step: number | null; index: number } | null>(null);
  if (lines.length === 0) return null;
  const available = lines.filter(({ line }) => profiles.has(line));
  const chosen = choice?.step === selectedStep ? choice.index : undefined;
  const current = available.find(s => s.index === chosen) ?? available.find(s => s.index === selectedStep) ?? available[0];
  const profile = current && profiles.get(current.line);
  if (!profile) return walkingOnly ? <p role="status" className="text-xs text-gray-600">
    {loading ? 'Yükseklik hesaplanıyor…' : 'Bu yürüyüş için yükseklik profili yok.'}
  </p> : null;
  return (
    <div data-elevation-open={expanded} className="rounded-xl border border-gray-200 bg-brand-light-blue/20">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="flex min-h-10 w-full flex-wrap items-center gap-x-2 rounded-xl px-2.5 text-xs font-semibold text-brand-dark-blue focus-visible:outline-2">
        <Mountain className="size-4" aria-hidden="true" />
        <span className="mr-auto">Yükseklik profili</span>
        <span className="inline-flex items-center gap-0.5 tabular-nums"><ArrowUpRight aria-hidden="true" className="size-3.5" />
          <span className="sr-only">Çıkış </span>{meters(profile.gain)}</span>
        <span className="inline-flex items-center gap-0.5 tabular-nums"><ArrowDownRight aria-hidden="true" className="size-3.5" />
          <span className="sr-only">İniş </span>{meters(profile.loss)}</span>
        <ChevronDown className={expanded ? 'size-4 rotate-180' : 'size-4'} aria-hidden="true" />
      </button>
      {expanded && <>
        {lines.length > 1 && <select aria-label="Yürüyüş etabı" className="mx-2 mb-2 max-w-full rounded-lg bg-white p-1 text-xs"
          value={current.index} onChange={e => setChoice({ step: selectedStep, index: Number(e.target.value) })}>
          {lines.map(({ line, index }, i) => <option key={index} value={index} disabled={!profiles.has(line)}>
            {i + 1}. yürüyüş · {profiles.has(line) ? formatTransitDistance(profiles.get(line)!.length) : 'Veri yok'}
          </option>)}
        </select>}
        <ElevationChart key={current.index} profile={profile} />
      </>}
    </div>
  );
}
