import type { IETTDurakDetay, IETTPlanlananSefer } from '../../types/iett.ts';
import { getDurakDetay, getHat, getPlanlananSeferSaati } from '../../services/iett.ts';
import { getStaticLinesByStop } from '../../services/iett-static.ts';
import { normalizeIettStaticCode } from '../iett-static/contracts.ts';
import { repairTurkishMojibake } from '../textEncoding.ts';
import { haversineDistanceMeters } from './distance.ts';
import { getNearbyTripCancellations } from './nearby-cancellations.ts';
import type { NearbyDeparture, NearbyDeparturesStop } from './nearby-departures-contract.ts';
import type { NearbyStop } from './spatial.ts';
import { directionKey } from './stop-directions.ts';
import type { IettAlertsResult } from '../../services/iett-alerts.ts';

const minute = 60_000;
const day = 1440 * minute;
const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
});
export type WeeklyLine = { stops: IETTDurakDetay[]; times: IETTPlanlananSefer[]; minutes: number };
type Line = WeeklyLine;
type ReadLine = (code: string) => Promise<Line | null>;

let durations: { until: number; promise: Promise<Map<string, number>> } | undefined;
function lineDurations() {
  if (!durations || durations.until <= Date.now()) {
    // GetHat supplies the round trip in minutes (e.g. 78.22 vs 39 one way on 11SA).
    const promise = getHat('', 5_000).then(rows => {
      if (!rows.length) throw new Error('Hat süreleri alınamadı.');
      return new Map(rows.map(row => [row.SHATKODU, Number(row.SEFER_SURESI) / 2]));
    });
    durations = { until: Date.now() + 60 * minute, promise };
    promise.catch(() => { if (durations?.promise === promise) durations.until = Date.now() + 30_000; });
  }
  return durations.promise;
}

async function loadLine(code: string): Promise<Line | null> {
  const lengths = await lineDurations();
  const minutes = lengths.get(code);
  // Some lines in the old spatial catalog no longer exist in GetHat.
  if (!minutes || !Number.isFinite(minutes) || minutes > 300) return null;
  const [stops, times] = await Promise.all([
    getDurakDetay(code, 5_000), getPlanlananSeferSaati(code, 5_000),
  ]);
  if (!stops.length || !times.length) return null;
  return { stops, times: times.filter(row => row.SHATKODU === code), minutes };
}

// Shared across nearby platforms and concurrent polls. Never cache a time-filtered
// board, cancellation or live estimate. A stalled upstream cannot grow the queue.
export function createLineReader(load: ReadLine) {
  const cache = new Map<string, { until: number; data: Promise<Line | null> }>();
  let running = 0;
  const queue: Array<() => void> = [];
  return (code: string): Promise<Line | null> => {
    const hit = cache.get(code);
    if (hit && hit.until > Date.now()) return hit.data;
    if (queue.length >= 48) return Promise.resolve(null);
    if (cache.size >= 256) cache.delete(cache.keys().next().value!);
    const data = new Promise<Line | null>(resolve => {
      const start = async () => {
        running++;
        try {
          resolve(await load(code));
        } catch {
          resolve(null);
        } finally {
          running--;
          queue.shift()?.();
        }
      };
      if (running < 4) void start();
      else queue.push(start);
    });
    const entry = { until: Infinity, data };
    cache.set(code, entry);
    void data.then(line => { entry.until = Date.now() + (line ? 30 * minute : 60_000); });
    return data;
  };
}
export const readWeeklyLine = createLineReader(loadLine);

// Offsets in milliseconds, shared by the stop board and the journey planner.
// GetHat supplies minutes for the whole line, not individual stop times.
export function stopOffsets(stops: IETTDurakDetay[], minutes: number): number[] | null {
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 300) return null;
  const distances = [0];
  let total = 0;
  for (const [index, current] of stops.entries()) {
    if (current.SIRANO !== index + 1 || !(current.YKOORDINATI > 39 && current.YKOORDINATI < 43)
      || !(current.XKOORDINATI > 27 && current.XKOORDINATI < 31)) return null;
    if (index === 0) continue;
    const prev = stops[index - 1];
    total += haversineDistanceMeters([prev.YKOORDINATI, prev.XKOORDINATI], [current.YKOORDINATI, current.XKOORDINATI]);
    distances.push(total);
  }
  if (!total) return null;
  return distances.map((meters, i) => i ? Math.max(1, Math.round(minutes * meters / total)) * minute : 0);
}

type Platform = { direction: string; origin: string; offset: number };
function platformFor(stops: IETTDurakDetay[], code: string, minutes: number): Platform | null {
  const i = stops.findIndex(stop => stop.DURAKKODU === code);
  if (i < 0 || i === stops.length - 1 || stops.slice(i + 1, -1).some(s => s.DURAKKODU === code)) return null;
  const direction = stops[i].YON_ADI.trim();
  const origin = stops[0].DURAKADI.trim();
  if (!origin || !direction) return null;
  // Like the CMS GTFS interpolation, weight the trip by distance along the
  // ordered stops. Never present this estimate as a vehicle observation.
  const offsets = stopOffsets(stops, minutes);
  return offsets && { direction, origin, offset: offsets[i] };
}

export function weeklyStarts(line: Line, code: string, way: string, now: number) {
  const midnight = Date.parse(clock.format(now) + 'T00:00:00+03:00');
  const starts = new Set<number>();
  for (const base of [midnight - day, midnight, midnight + day]) {
    const weekday = new Date(base + 12 * 60 * minute).getUTCDay();
    const kind = weekday === 0 ? 'P' : weekday === 6 ? 'C' : 'I';
    for (const row of line.times) {
      // Only the base path is verified by DurakDetay. A detour may skip this stop.
      if (row.SHATKODU !== code || row.SYON !== way || row.SGUNTIPI !== kind
        || row.SGUZERAH !== code + '_' + way + '_D0' || !/^(?:[0-3]\d|4[0-7]):[0-5]\d$/u.test(row.DT)) continue;
      const [h, m] = row.DT.split(':').map(Number);
      starts.add(base + (h * 60 + m) * minute);
    }
  }
  return [...starts].sort((a, b) => a - b);
}

function departures(line: Line, code: string, stopCode: string, now: number, horizon: number, limit: number) {
  const rows: NearbyDeparture[] = [];
  for (const way of ['G', 'D']) {
    // SOAP and GTFS do not use interchangeable direction letters.
    const path = line.stops.filter(s => s.HATKODU === code && s.YON === way).sort((a, b) => a.SIRANO - b.SIRANO);
    const platform = platformFor(path, stopCode, line.minutes);
    if (!platform) continue;
    const starts = weeklyStarts(line, code, way, now)
      .filter(start => start + platform.offset >= now && start + platform.offset <= horizon);
    for (const start of starts.slice(0, limit)) {
      rows.push({ lineCode: code, direction: platform.direction, source: 'scheduled',
        departureAt: new Date(start + platform.offset).toISOString(),
        ...(platform.offset && { plannedOrigin: { name: platform.origin, departureAt: new Date(start).toISOString() } }),
      });
    }
  }
  return rows;
}

export async function weeklyStopBoard(
  { stop, distanceMeters }: NearbyStop, now: Date, horizon: Date, signal: AbortSignal,
  alerts: Promise<IettAlertsResult | null> | null, knownCodes: readonly string[] | undefined,
  groupDirections: boolean, limit: number, read: ReadLine = readWeeklyLine,
): Promise<NearbyDeparturesStop> {
  const stopCode = stop.stopCode;
  const passing = knownCodes ?? (stopCode ? await getStaticLinesByStop(stopCode).then(
    r => r.data.map(line => line.hatKodu), () => []) : []);
  const codes = [...new Set(passing.map(normalizeIettStaticCode).filter((c): c is string => c !== null))];
  const rows: NearbyDeparture[] = [];
  let completed = 0;
  signal.throwIfAborted();
  const work = Promise.allSettled(codes.slice(0, 48).map(async code => {
    const line = await read(code);
    if (!line || !stopCode || signal.aborted) return;
    const found = departures(line, code, stopCode, now.getTime(), horizon.getTime(), limit);
    rows.push(...found);
    completed++;
  }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise(resolve => { timer = setTimeout(resolve, 10_000); })]);
  clearTimeout(timer);
  signal.throwIfAborted();
  const feed = await alerts;
  const cancellations = feed ? getNearbyTripCancellations(feed, now, new Set(codes)) : [];
  const sorted = rows.slice().sort((a, b) => a.departureAt.localeCompare(b.departureAt) || a.lineCode.localeCompare(b.lineCode));
  for (const row of sorted) {
    const matches = cancellations.filter(notice => notice.lineCode === row.lineCode
      && notice.scheduledAt === (row.plannedOrigin?.departureAt ?? row.departureAt)
      && directionKey(notice.origin) === directionKey(row.plannedOrigin?.name ?? stop.name));
    if (matches.length === 1) row.cancelled = true;
  }
  return {
    stopId: stop.stopId, stopCode, name: repairTurkishMojibake(stop.name),
    coordinate: [stop.latitude, stop.longitude], distanceMeters: Math.round(distanceMeters),
    departures: groupDirections ? sorted : sorted.slice(0, limit), timetable: 'iett-weekly',
    ...((!completed || completed < codes.length) && { incompleteSchedule: true as const }),
    ...(alerts && !feed && { cancellationsUnavailable: true as const }),
    ...(cancellations.length > 0 && { cancellations }),
  };
}
