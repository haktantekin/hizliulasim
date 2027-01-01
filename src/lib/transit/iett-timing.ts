import type { IETTDurakDetay } from '../../types/iett.ts';
import { readVehicles, type Vehicle } from '../../app/harita/ortakoy/vehicles.ts';
import type { TransitAlightingOption, TransitItinerary, TransitLeg } from './contracts.ts';
import type { NearbyCancellation } from './nearby-departures-contract.ts';
import { directionKey } from './stop-directions.ts';
import { estimateWalk } from './spatial.ts';
import { stopOffsets, weeklyStarts, type WeeklyLine } from './weekly-stop-times.ts';

type Bus = Extract<TransitLeg, { kind: 'ride' }>;
type Path = { stops: IETTDurakDetay[]; offsets: number[]; from: number; to: number; way: string };
export type TimingData = { line: WeeklyLine; fleet?: unknown };
export type TimingCandidate = {
  itinerary: TransitItinerary;
  walks: { seconds: number; minimumTransfer?: number }[];
};
const minute = 60_000;
const { boardingBufferSeconds, transferBufferSeconds } = estimateWalk(0);
const clock = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// A shared stop name is not a match. Require the actual platforms, in order,
// plus the intermediate stop sequence, on one unambiguous operator direction.
function identify(ride: Bus, line: WeeklyLine): Path | undefined {
  const found: Path[] = [];
  for (const way of ['G', 'D']) {
    const stops = line.stops.filter(s => s.HATKODU === ride.lineCode && s.YON === way)
      .sort((a, b) => a.SIRANO - b.SIRANO);
    const from = stops.findIndex(s => s.DURAKKODU === ride.board.code);
    const to = from + ride.stopCount;
    if (from < 0 || to <= from || to >= stops.length || stops[to].DURAKKODU !== ride.alight.code
      || stops.some((s, i) => i !== from && s.DURAKKODU === ride.board.code)
      || !ride.stops || ride.stops.length !== ride.stopCount + 1
      || ride.stops.some((s, i) => {
        const row = stops[from + i];
        return directionKey(row.DURAKADI) !== directionKey(s.name)
          || Math.hypot((row.XKOORDINATI - s.coordinate[1]) * 84000, (row.YKOORDINATI - s.coordinate[0]) * 111000) > 120;
      })) continue;
    const offsets = stopOffsets(stops, line.minutes);
    if (offsets) found.push({ stops, offsets, from, to, way });
  }
  return found.length === 1 ? found[0] : undefined;
}

// Locate the observation on one of the two segments touching its reported stop.
// An observation just past boarding can retire a planned call but never offer it.
function vehicleOffset(vehicle: Vehicle, { stops, offsets }: Path) {
  const i = stops.findIndex(s => s.DURAKKODU === vehicle.stopCode);
  if (i < 0 || stops.some((s, j) => j !== i && s.DURAKKODU === vehicle.stopCode)) return;
  let nearest = 140;
  let progress: number | undefined;
  for (const j of [i - 1, i]) {
    const a = stops[j], b = stops[j + 1];
    if (!a || !b) continue;
    const dx = (b.XKOORDINATI - a.XKOORDINATI) * 84000, dy = (b.YKOORDINATI - a.YKOORDINATI) * 111000;
    const x = (vehicle.point[0] - a.XKOORDINATI) * 84000, y = (vehicle.point[1] - a.YKOORDINATI) * 111000;
    const fraction = Math.min(1, Math.max(0, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    const distance = Math.hypot(x - dx * fraction, y - dy * fraction);
    if (distance >= nearest) continue;
    nearest = distance;
    progress = offsets[j] + fraction * (offsets[j + 1] - offsets[j]);
  }
  return progress;
}

function nextBus(ride: Bus, path: Path, data: TimingData, ready: number, now: number,
  cancellations: readonly NearbyCancellation[]) {
  const { stops, from, offsets, way } = path;
  const code = ride.lineCode;
  const origin = directionKey(stops[0].DURAKADI);
  const starts = weeklyStarts(data.line, code, way, ready);
  if (!starts.length && !data.line.times.some(r => r.SGUZERAH === code + '_' + way + '_D0')) return undefined;
  const cancelled = new Set(cancellations.filter(c => c.lineCode === code && directionKey(c.origin) === origin)
    .map(c => Date.parse(c.scheduledAt)));
  const candidates = starts.filter(start => !cancelled.has(start))
    .map(start => ({ scheduled: start + offsets[from], at: start + offsets[from], observed: 0 }));
  const additional: { observed: number; at: number; scheduled?: undefined }[] = [];

  // Pair one recent vehicle with at most one planned call. Replace that call
  // before filtering for readiness, so a missed bus cannot reappear on time.
  if (data.fleet && from > 0 && ready <= now + 25 * minute) {
    const { vehicles } = readVehicles(data.fleet, now, code, (_, raw) =>
      raw.guzergahkodu === code + '_' + way + '_D0'
      && (!raw.yon || directionKey(raw.yon) === directionKey(stops[from].YON_ADI)));
    const matches = vehicles.flatMap(vehicle => {
      const progress = vehicleOffset(vehicle, path);
      if (!progress || progress === offsets.at(-1)) return [];
      const estimate = vehicle.time + offsets[from] - progress;
      if (estimate > now + 25 * minute || estimate < now - 4 * minute) return [];
      const at = Math.round(estimate / 1000) * 1000;
      const nearest = candidates.reduce<typeof candidates[number] | undefined>((best, candidate) =>
        !best || Math.abs(at - candidate.scheduled) < Math.abs(at - best.scheduled) ? candidate : best, undefined);
      const error = nearest ? Math.abs(at - nearest.scheduled) : Infinity;
      if ([...cancelled].some(start => Math.abs(at - offsets[from] - start) <= Math.min(error, 12 * minute))) return [];
      const tolerance = progress >= offsets[from] ? 4 : 12;
      if (!nearest || error > tolerance * minute) {
        // A special-day service can be well outside the regular timetable.
        // Only offer it from a fresh, en-route observation. Never attribute
        // a timetable time or reinstate a potentially cancelled departure.
        if (vehicle.time >= now - 90_000 && progress < offsets[from] && at >= ready) {
          additional.push({ at, observed: vehicle.time });
        }
        return [];
      }
      return [{ nearest, at, observed: vehicle.time }];
    });
    for (const m of matches.sort((a, b) => Math.abs(a.at - a.nearest.scheduled) - Math.abs(b.at - b.nearest.scheduled))) {
      if (!m.nearest.observed) Object.assign(m.nearest, { at: m.at, observed: m.observed });
    }
  }
  return [...candidates, ...additional].filter(c => c.at >= ready).sort((a, b) => a.at - b.at)[0] ?? null;
}

function clockTimes(start: number, end: number) {
  return { durationMinutes: Math.ceil((end - start) / minute), departureTime: clock.format(start), arrivalTime: clock.format(end) };
}

// Unavailable data preserves the entire original candidate. A verified timetable
// with no catchable service excludes it. Never blend a new first departure with
// an old transfer, nor assign bus times to a rail or minibus leg.
export function timeBusRoute({ itinerary, walks }: TimingCandidate, feeds: ReadonlyMap<string, TimingData>,
  start: number, now: number, cancellations: readonly NearbyCancellation[] = []): TransitItinerary | undefined | null {
  const steps: TransitLeg[] = [];
  let cursor = start;
  let earliestTransfer = start;
  let walked = 0, boardings = 0;
  for (const step of itinerary.steps) {
    if (step.kind === 'walk') {
      const walk = walks[walked++];
      if (!walk || !Number.isFinite(walk.seconds) || walk.seconds < 0) return;
      const { seconds, minimumTransfer } = walk;
      if (minimumTransfer !== undefined) earliestTransfer = cursor + minimumTransfer * 1000;
      const end = cursor + seconds * 1000;
      steps.push({ ...step, ...clockTimes(cursor, end) });
      cursor = end;
      continue;
    }
    if (step.mode !== 'bus') return;
    const data = feeds.get(step.lineCode);
    if (!data) return;
    const path = identify(step, data.line);
    if (!path) return;
    const ready = Math.max(earliestTransfer, cursor + (boardings++ ? transferBufferSeconds : boardingBufferSeconds) * 1000);
    const bus = nextBus(step, path, data, ready, now, cancellations);
    if (bus === undefined) return;
    if (!bus || bus.at - start > 360 * minute) return null;
    const { from, to, offsets, stops } = path;
    const travel = (i: number) => Math.max(minute, offsets[i] - offsets[from]);
    const boardedAt = bus.at;
    const arrival = boardedAt + travel(to);
    function option(item: TransitAlightingOption | undefined, i: number) {
      if (!item || i <= from || !stops[i] || stops[i].DURAKKODU !== item.point.code) return;
      // Two adjacent stops can share a displayed minute. Keep the option and
      // preserve chronological order for rerouting and connection checks.
      const at = boardedAt + travel(i);
      const adjacent = i < to ? Math.min(at, arrival - 1000) : Math.max(at, arrival + 1000);
      return { ...item, durationMinutes: Math.ceil((adjacent - boardedAt) / minute), arrivalAt: new Date(adjacent).toISOString() };
    }
    const previous = option(step.alightingOptions?.previous, to - 1);
    const next = option(step.alightingOptions?.next, to + 1);
    const alightingOptions = { ...(previous && { previous }), ...(next && { next }) };
    steps.push({ ...step, ...clockTimes(bus.at, arrival), estimatedDuration: true,
      alightingOptions: Object.keys(alightingOptions).length ? alightingOptions : undefined,
      iettTiming: { ...(bus.scheduled !== undefined && { scheduledAt: new Date(bus.scheduled).toISOString() }),
        waitMinutes: Math.round((bus.at - cursor) / minute),
        ...(bus.observed ? { source: 'vehicle', observedAt: new Date(bus.observed).toISOString() } : { source: 'schedule' }) },
    });
    cursor = arrival;
  }
  if (!boardings || walked !== walks.length) return;
  return { ...itinerary, steps, ...clockTimes(start, cursor),
    departureAt: new Date(start).toISOString(), arrivalAt: new Date(cursor).toISOString() };
}
