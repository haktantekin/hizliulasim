import type { IETTDurakDetay } from '../../types/iett.ts';
import { isIettRouteDirection } from '../../lib/iett-route-variant-codes.ts';

type IndexRow = { code: string; direction: string; terminal: string; stops: string };
type Route = Omit<IndexRow, 'stops'> & { stops: string[] };
export type Overlap = Omit<IndexRow, 'stops'> & { from: number; to: number };

// Anchor at an ordered pair of stop IDs. Identically named platforms and buses
// crossing at only one stop do not establish an alternative.
export function createLineMatcher(index: { version: string; routes: readonly IndexRow[] }) {
  const edges = new Map<string, { route: Route; at: number }[]>();
  for (const row of index.routes) {
    if (!isIettRouteDirection(row.direction) || !row.terminal || !row.code) continue;
    const route = { ...row, stops: row.stops.split(' ') };
    for (let at = 0; at + 1 < route.stops.length; at++) {
      const edge = route.stops[at] + '/' + route.stops[at + 1];
      const entries = edges.get(edge);
      if (entries) entries.push({ route, at });
      else edges.set(edge, [{ route, at }]);
    }
  }

  return (version: string | null, stops: readonly IETTDurakDetay[]) => {
    const result: Overlap[] = [];
    if (!version || index.version !== version || stops.length < 2) return result;
    const first = stops[0];
    if (!isIettRouteDirection(first.YON) || stops.some((s, i) =>
      s.HATKODU !== first.HATKODU || s.YON !== first.YON || s.SIRANO !== i + 1
      || !/^\d{1,12}$/u.test(s.DURAKKODU))) return result;

    const ids = stops.map(s => s.DURAKKODU);
    const seen = new Set<string>();
    for (let from = 0; from + 1 < ids.length; from++) {
      const candidates = edges.get(ids[from] + '/' + ids[from + 1]);
      if (!candidates) continue;
      for (const { route, at } of candidates) {
        // D/G are per line. A different letter on the other line may still
        // travel in the same direction. Compare the actual platform order.
        if (first.HATKODU === route.code || (from > 0 && at > 0 && ids[from - 1] === route.stops[at - 1])) continue;
        let to = from + 1;
        while (to + 1 < ids.length && ids[to + 1] === route.stops[at + to + 1 - from]) to++;
        const key = [route.code, route.direction, from, to].join('/');
        if (seen.has(key)) continue;
        seen.add(key);
        result.push({ code: route.code, terminal: route.terminal, direction: route.direction, from, to });
      }
    }
    return result.sort((a, b) => (b.to - b.from) - (a.to - a.from) || a.from - b.from || a.code.localeCompare(b.code, 'tr-TR'));
  };
}
