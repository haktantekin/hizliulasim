import type { IETTDurakDetay } from '@/types/iett';
import { after } from 'next/server';
import catalog from '@/data/iett-line-index.snapshot.json';
import { getMetroSnapshot } from '@/services/metro';
import { loadGuidePoints } from '@/services/guide-points-cache';
import { iettHospitalVariantCode, iettHospitalVariantParentCode } from '@/lib/iett-route-variant-codes';
import { getIett19vPatterns, iett19vSnapshotVersion } from './bus-route-variants';
import type { LinePageData } from './iett-page-data';
import { createLineMatcher } from './line-alternatives';
import { lineConnections, nearestConnections } from './line-connections';

let matcher: ReturnType<typeof createLineMatcher> | undefined;

// An optional map feed must not hold up the timetable or break an otherwise valid line.
async function optional<T>(load: Promise<T>) {
  const pending = load.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([pending, new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), 500);
    })]);
    if (!result) after(async () => { await pending; });
    return result;
  } finally {
    clearTimeout(timer);
  }
}

function mainStops(code: string, data: LinePageData): IETTDurakDetay[] {
  if (code !== iettHospitalVariantParentCode && code !== iettHospitalVariantCode) return data.stops;
  if (data.freshness.version !== iett19vSnapshotVersion) return [];
  // A ring and the hospital branch share the parent timetable, not its stop list.
  return getIett19vPatterns(code, data.schedules.map(group => group.first))
    .filter(p => p.displayCode === code && p.group !== 'ring').flatMap(p => p.stops);
}

export async function lineJourneys(code: string, data: LinePageData) {
  const stops = mainStops(code, data);
  if (!stops.length) return [];
  const [metro, guides] = await Promise.all([optional(getMetroSnapshot()), optional(loadGuidePoints())]);
  const nearby = lineConnections(stops, metro, guides);
  const version = data.freshness.version;
  // The full index stays on the server. Never compare two versions of the network.
  const match = version === catalog.version ? matcher ??= createLineMatcher(catalog) : null;
  return (['D', 'G'] as const).flatMap(direction => {
    const ordered = stops.filter(s => s.YON === direction).sort((a, b) => a.SIRANO - b.SIRANO);
    const terminal = ordered.at(-1)?.YON_ADI.trim();
    if (!terminal || ordered.length < 2 || ordered.some((s, i) => s.HATKODU !== code
      || s.SIRANO !== i + 1 || s.YON_ADI.trim() !== terminal)) return [];
    const alternatives = match?.(version, ordered) ?? [];
    const transfers = nearestConnections(nearby.transfers, direction);
    const places = nearestConnections(nearby.guides, direction);
    if (!alternatives.length && !transfers.length && !places.length) return [];
    return [{
      direction, terminal, alternatives, transfers, places,
      stops: ordered.map(s => ({ id: s.DURAKKODU, name: s.DURAKADI })),
    }];
  });
}

export type LineJourney = Awaited<ReturnType<typeof lineJourneys>>[number];
