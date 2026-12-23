import type { Period } from '../regional.ts';
import type { GaziantepDirection } from '../gaziantep.ts';
interface FeedLine {
  id: string;
  short: string;
  long: string;
}
interface FeedStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
}
type Index<T> = Record<string, Record<string, T>>;
export type CommunityLine = FeedLine & { directions: GaziantepDirection[] };
async function load<T>(slug: string, key: string, signal: AbortSignal): Promise<T> {
  const res = await fetch('https://egezenn.github.io/kk-gtfs/data/cities/' + slug + '/' + key + '.json.gz', {
    signal,
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
  });
  if (!res.ok) throw Error('source unavailable');
  const bytes = new Uint8Array(await res.arrayBuffer());
  const body =
    bytes[0] === 31 && bytes[1] === 139
      ? new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
      : bytes;
  return new Response(body).json();
}
export async function directory(slug: string, signal: AbortSignal, period: Period) {
  const [routes, stops, seqs, schedules, ids, shapes] = await Promise.all([
    load<FeedLine[]>(slug, 'routes', signal),
    load<FeedStop[]>(slug, 'stops', signal),
    load<Index<string[]>>(slug, 'stop_sequences', signal),
    load<Index<{ times: Record<string, string[]> }>>(slug, 'timetables', signal),
    load<Index<string>>(slug, 'trips', signal).catch(() => null),
    load<Record<string, [number, number][]>>(slug, 'shapes', signal).catch(() => null),
  ]);
  const lookup = new Map(
    stops.filter((p) => p.lat > 35 && p.lat < 43 && p.lon > 25 && p.lon < 46).map((p) => [String(p.id), p]),
  );
  const lines: CommunityLine[] = [];
  for (const route of routes) {
    if (!route.short || !route.long || /\btest\b/i.test(route.long)) continue;
    const directions: GaziantepDirection[] = [];
    for (const [dir, codes] of Object.entries(seqs[route.id] || {})) {
      const points = codes.flatMap((code) => {
        const p = lookup.get(String(code));
        return p ? [{ name: p.name, code: String(code), latitude: p.lat, longitude: p.lon }] : [];
      });
      if (points.length < 2) continue;
      const times = schedules[route.id]?.[dir]?.times;
      const week = ['weekday', 'saturday', 'sunday'].map((k) =>
        (times?.[k] || []).filter((x) => /^\d\d:[0-5]\d$/.test(x)),
      );
      if (period.sharedWeekend) {
        if (!week[1].length) week[1] = week[2];
        if (!week[2].length) week[2] = week[1];
      }
      if (period.daily) {
        const daily = week.find((values) => values.length);
        if (daily) for (const [index, values] of week.entries()) if (!values.length) week[index] = daily;
      }
      const shape = shapes?.[ids?.[route.id]?.[dir] || ''] || [];
      directions.push({
        stops: points.map((p, i) => ({ ...p, order: i + 1 })),
        week,
        shape: shape.filter(([y, x]) => y > 35 && y < 43 && x > 25 && x < 46).map(([y, x]) => [x, y]),
      });
    }
    if (directions.length) lines.push({ ...route, directions });
  }
  if (!lines.length) throw Error('missing stop sequences');
  return lines.sort((a, b) => String(a.short).localeCompare(String(b.short), 'tr', { numeric: true }));
}
