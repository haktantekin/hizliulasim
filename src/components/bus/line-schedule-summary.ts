import type { IETTPlanlananSefer } from '../../types/iett.ts';
import { getIettServiceDisplayCode, isIettRouteDirection } from '../../lib/iett-route-variant-codes.ts';
import { serviceClock } from './stop-line-info.ts';

const days = [['C', 'Hafta içi'], ['I', 'Cumartesi'], ['P', 'Pazar']] as const;
export const departurePeriods = [
  { label: 'Sabah', start: 6, end: 10 },
  { label: 'Öğle', start: 11, end: 15 },
  { label: 'Akşam', start: 16, end: 20 },
] as const;

// Preserve GTFS service-day ordering. For instance, 24:10 comes after 23:55.
function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

function meanGap(first: number, last: number, count: number) {
  // A single gap is not enough to describe a frequency.
  return count >= 3 ? Math.round((last - first) * 10 / (count - 1)) / 10 : null;
}

function summarizeDay(label: string, times: Set<string>) {
  let first = '99:99';
  let last = '';
  const bands = departurePeriods.map(() => ({ count: 0, start: Infinity, end: 0 }));
  for (const time of times) {
    if (time < first) first = time;
    if (time > last) last = time;
    const minute = minutes(time);
    const index = departurePeriods.findIndex(({ start, end }) => minute >= start * 60 && minute < end * 60);
    if (index === -1) continue;
    const band = bands[index];
    band.count++;
    band.start = Math.min(band.start, minute);
    band.end = Math.max(band.end, minute);
  }

  // The sum of consecutive intervals is last minus first, even for unsorted input.
  return {
    label, count: times.size, first: serviceClock(first), last: serviceClock(last),
    average: meanGap(minutes(first), minutes(last), times.size),
    periods: bands.map(({ start, end, count }) => meanGap(start, end, count)),
  };
}

export function summarizeLineSchedules(code: string, schedules: readonly IETTPlanlananSefer[]) {
  const routes = new Map<string, {
    direction: string; pattern: string; destination: string; times: Map<string, Set<string>>;
  }>();
  for (const row of schedules) {
    if (!isIettRouteDirection(row.SYON) || !days.some(([day]) => day === row.SGUNTIPI)
      || !row.SGUZERAH?.trim() || !/^(?:[0-6]\d|7[01]):[0-5]\d$/.test(row.DT)
      || getIettServiceDisplayCode(row.SHATKODU, row.SGUZERAH) !== code) continue;

    // Even identical destinations can correspond to different stop sequences.
    const destination = row.GUZERGAH_ISARETI?.trim() || '';
    const key = JSON.stringify([row.SYON, row.SGUZERAH, destination]);
    let route = routes.get(key);
    if (!route) {
      route = { direction: row.SYON, pattern: row.SGUZERAH, destination, times: new Map() };
      routes.set(key, route);
    }
    const times = route.times.get(row.SGUNTIPI);
    if (times) times.add(row.DT);
    else route.times.set(row.SGUNTIPI, new Set([row.DT]));
  }

  return Array.from(routes, ([key, { direction, pattern, destination, times }]) => {
    const rows = days.flatMap(([day, label]) => {
      const departures = times.get(day);
      return departures ? [summarizeDay(label, departures)] : [];
    });
    return { key, direction, pattern, destination, rows, total: rows.reduce((sum, row) => sum + row.count, 0) };
  }).sort((a, b) => b.total - a.total);
}

export type LineScheduleSummaryRow = ReturnType<typeof summarizeLineSchedules>[number];
