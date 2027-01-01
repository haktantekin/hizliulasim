import { lineFile, planUrl, preferredWay, roadUrl } from './line-files.ts';
import { routeFileCode } from '../../../lib/maps/iett-link.ts';
import type { BoardLine } from './stop-board.ts';
import type { Point } from './engine-types.ts';
import type { Stop } from './data.ts';
import { directionKey } from '../../../lib/transit/stop-directions.ts';
import { getIettLiveVehicleDirection } from '../../../lib/iett-live-direction.ts';
import { inCorridor, readVehicles } from './vehicles.ts';

export type Selection = BoardLine & { code: string; name: string; href: string };
export type Plan = BoardLine & { stops: Stop[]; current?: boolean };
type Road = { path: Point[]; stops: Omit<Stop, 'code'>[] };
export type ServiceRoute = Plan & { path: Point[]; anchor: number; roadId?: string; opposite: Set<string> };
const distance = ([x, y]: Point, [a, b]: Point) => Math.hypot((x - a) * 84000, (y - b) * 111000);
const valid = (p: Point) =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every(Number.isFinite) &&
  p[0] > 27 &&
  p[0] < 31 &&
  p[1] > 40 &&
  p[1] < 42;

export function pickPlan(plans: Plan[], selected: Selection): ServiceRoute {
  const plan = plans.find(
    (p) =>
      p.way === selected.way &&
      p.direction === selected.direction &&
      p.lineCode === selected.lineCode &&
      p.pattern === selected.pattern &&
      p.stops.some((s) => s.code === selected.code),
  );
  if (!plan || plan.stops.length < 2 || plan.stops.some((s) => !s.code || !s.name || !valid(s.point)))
    throw Error('Durak ve yön eşleşmedi.');
  const opposite = new Set(
    plans.filter((p) => p.direction !== plan.direction).flatMap((p) => p.stops.map((s) => s.code)),
  );
  return {
    ...plan,
    anchor: plan.stops.findIndex((s) => s.code === selected.code),
    path: plan.stops.map((s) => s.point),
    opposite,
  };
}

// G/D in the static package can be reversed relative to the road and fleet APIs.
// Verify ordered stops, including the selected platform, before using a road.
export function matchRoad(plan: ServiceRoute, road: Road, roadId: string, fromDetail = false): ServiceRoute | null {
  if (
    !road ||
    !Array.isArray(road.stops) ||
    !Array.isArray(road.path) ||
    road.stops.length < 2 ||
    road.path.length < 2 ||
    !road.path.every(valid)
  )
    return null;
  const n = plan.stops.length;
  if (road.stops.length > n * 1.3 || road.stops.length < n * 0.7) return null;
  let start = 0,
    count = 0,
    anchor = -1;
  // A line detail link must keep the published stop numbers and platform codes.
  // The road service can omit scheduled calls or add unnumbered waypoints.
  const scheduled = fromDetail || plan.current ? plan.stops.slice() : null;
  const stops: Stop[] = [];
  for (const [j, item] of road.stops.entries()) {
    if (!valid(item.point) || !item.name) return null;
    let idx = -1,
      best = Infinity;
    for (let i = start; i < n; i++) {
      const s = plan.stops[i],
        delta = distance(s.point, item.point);
      if (delta > 250) continue;
      // The live map sometimes moves a stop along the same street. For larger
      // shifts require both neighbouring names, in order, on this platform's leg.
      if (
        delta > 85 &&
        ![-1, 1].every((k) => {
          const expected = plan.stops[i + k],
            actual = road.stops[j + k];
          return expected && actual && directionKey(expected.name) === directionKey(actual.name);
        })
      )
        continue;
      const same = directionKey(s.name) === directionKey(item.name);
      if (!same && delta > 15) continue;
      const score = delta + (same ? 0 : 80);
      if (score < best) {
        best = score;
        idx = i;
      }
      if (same && delta < 2) break;
    }
    if (idx !== -1) {
      if (scheduled) scheduled[idx] = { ...plan.stops[idx], point: item.point };
      if (idx === plan.anchor) anchor = stops.length;
      count++;
      start = idx + 1;
    }
    stops.push({ ...item, code: plan.stops[idx]?.code ?? '' });
  }
  if (
    (!scheduled && anchor < 0) ||
    count < Math.max(n, stops.length) * 0.74 ||
    distance(stops[0].point, plan.stops[0].point) > 350 ||
    distance(stops.at(-1)!.point, plan.stops.at(-1)!.point) > 350
  )
    return null;
  if (scheduled) {
    if (scheduled.some((s, i) => s === plan.stops[i] && !inCorridor(s.point, [road.path], 120))) return null;
    return { ...plan, path: road.path, stops: scheduled, roadId };
  }
  return { ...plan, path: road.path, stops, anchor, roadId };
}

export async function loadRoute(root: string, selection: Selection, signal: AbortSignal, fromDetail = false) {
  const code = routeFileCode(selection.lineCode);
  if (!code) throw Error('Hat kodu geçersiz');
  // Start only the preferred geometry in parallel. When the direction
  // doesn't match, still verify and try the other road in the usual order.
  async function readRoad(way: string) {
    const id = selection.lineCode + '_' + way + '_D0';
    try {
      const response = await lineFile(roadUrl(root, id), signal);
      if (response.ok) return { id, road: await response.json() };
    } catch {
      // A failed road is optional. The caller still propagates cancellation.
    }
  }
  const preferred = readRoad(preferredWay(selection.way));
  const response = await lineFile(planUrl(root, code), signal);
  if (!response.ok) throw Error('Hat verisi bulunamadı.');
  const plan = pickPlan(await response.json(), selection);
  for (const first of [true, false]) {
    signal.throwIfAborted();
    const result = await (first ? preferred : readRoad(plan.way));
    signal.throwIfAborted();
    if (result) {
      const road = matchRoad(plan, result.road, result.id, fromDetail);
      if (road) return road;
    }
  }
  return plan;
}

export function routeFleet(route: ServiceRoute, input: unknown, now: number) {
  const codes = new Set(route.stops.map((s) => s.code).filter(Boolean));
  const headsign = directionKey(route.direction);
  const terminals = new Set([headsign, directionKey(route.stops.at(-1)!.name)]);
  return readVehicles(input, now, route.lineCode, (v, raw) => {
    const known = codes.has(v.stopCode),
      opposite = route.opposite.has(v.stopCode);
    if (opposite && !known) return false;
    const liveWay = getIettLiveVehicleDirection(raw);
    const verifiedWay = route.roadId?.split('_')[1];
    if (verifiedWay && liveWay && verifiedWay !== liveWay) return false;
    const exact = !!route.roadId && raw.guzergahkodu === route.roadId;
    const toTerminal = terminals.has(directionKey(raw.yon));
    if (!exact && !toTerminal && (!known || opposite || (raw.yon.length > 1 && !verifiedWay))) return false;

    if (!inCorridor(v.point, [route.path], route.roadId ? 180 : 480)) return false;
    v.direction = route.way;
    return true;
  });
}
