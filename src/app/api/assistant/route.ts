import { catalog, calendar } from '@/services/regional';
import { getFerryCatalog } from '@/services/open-transit';
import { isOperator, regions } from '@/lib/regional';
import { getStaticSchedules, getStaticRouteStops } from '@/services/iett-static';
import { getIstanbulLines } from '@/services/bus-directory';
import { getIett19vPatterns } from '@/components/bus/bus-route-variants';
import { withEgoDepartures } from '@/app/otobus-hatlari/ankara/[hatKodu]/ankaraSchedule';
import { getIettServiceDisplayCode } from '@/lib/iett-route-variant-codes';
import { getEgoBusLines, getEgoBusLine } from '@/services/ego-bus';
import { getEshotBusLines, getEshotBusLine } from '@/services/eshot-bus';
import { getEskisehirBusLines, getEskisehirBusLine } from '@/services/eskisehir-bus';
import { getAdanaBusDirectory, getAdanaBusLine } from '@/services/adana-bus';
import { getGaziantepDirectory, getGaziantepLine } from '@/services/gaziantep';
import { getKonyaBusDirectory, getKonyaBusLine } from '@/services/konya-bus';
import { cityMinibuses, minibusProvince } from '@/services/cityMinibuses';
import { fetchMinibusLines, fetchMinibusCachedLine } from '@/services/minibus';
import { weekDays, type Line, type Direction } from '@/lib/assistant/types';
import type { EshotDirection } from '@/lib/eshotBus';

export const runtime = 'nodejs';

function week(times: string[][]) {
  return Object.fromEntries(weekDays.map((day, i) => [day, times[i] || []]));
}
function direction(name: string, stops: { name: string }[], days: Direction['days']): Direction {
  return { name, stops: stops.map((s) => s.name), days };
}
function dated(d: EshotDirection) {
  return direction(d.destination, d.stops, d.departures);
}
function weekly(d: { stops: { name: string }[]; week: string[][] }, i: number) {
  return direction(d.stops.at(-1)?.name || i + 1 + '. yön', d.stops, week(d.week));
}

async function directory(city: string, mini: boolean): Promise<Line[]> {
  const root = (mini ? '/minibus-hatlari/' : '/otobus-hatlari/') + city;
  const line = (r: { code: string; name: string; slug?: string }) => {
    const id = r.slug || r.code;
    return {
      id,
      code: r.code,
      name: r.name,
      href: root + '/' + encodeURIComponent(r.slug || r.code.toLowerCase()),
    };
  };
  if (mini) {
    if (city === 'istanbul') return (await fetchMinibusLines()).map(line);
    if (city === 'ankara') return (await import('@/lib/ankaraMinibus')).ankaraMinibusLines.map(line);
    if (city === 'izmir') return (await import('@/lib/izmirMinibus')).izmirMinibusLines.map(line);
    const province = minibusProvince(city);
    if (!province) return [];
    return (await cityMinibuses(province)).lines.map((r) => ({
      ...line({ ...r, code: r.name.match(/^[\p{L}]*\d+[\p{L}]*/u)?.[0] || '' }),
      ...(r.listing ? { href: root } : {}),
    }));
  }
  switch (city) {
    case 'istanbul': {
      return (await getIstanbulLines()).lines.map(({ code, name }) => ({
        id: code,
        code,
        name,
        href: '/otobus-hatlari/' + encodeURIComponent(code.toLowerCase()),
      }));
    }
    case 'izmir':
      return (await getEshotBusLines()).map(line);
    case 'ankara':
      return (await getEgoBusLines()).map(line);
    case 'eskisehir':
      return (await getEskisehirBusLines()).map(line);
    case 'adana':
      return (await getAdanaBusDirectory()).lines.map(line);
    case 'konya':
      return (await getKonyaBusDirectory()).lines.map(line);
    case 'gaziantep':
      return (await getGaziantepDirectory()).lines.map(line);
    case 'kocaeli':
      return (await catalog('kocaeli')).lines.map(line);
    default:
      if (isOperator(city))
        return (await catalog(city)).groups.flatMap((g, i) =>
          (g.items || []).map((item, j) => ({
            id: i + '-' + j,
            code: item.name.match(/^(?:Hat\s*)?([\p{L}]*\d+[\p{L}-]*\d*)/iu)?.[1] || item.id || '',
            name: item.name,
            href: root,
          })),
        );
      return [];
  }
}

async function details(city: string, id: string, mini: boolean): Promise<Direction[]> {
  if (mini) {
    if (city === 'istanbul') {
      const cached = (await fetchMinibusCachedLine(id))?.data;
      if (!cached) return [];
      const s = cached.schedule;
      return [
        direction(
          'Gidiş',
          cached.stopsVerified ? cached.stops : [],
          week([s.weekdayOutbound, s.weekendOutbound, s.weekendOutbound]),
        ),
        direction('Dönüş', [], week([s.weekdayReturn, s.weekendReturn, s.weekendReturn])),
      ];
    }
    const province = minibusProvince(city);
    if (!province) return [];
    const row = (await cityMinibuses(province)).lines.find((r) => r.slug === id);
    return row?.routes?.map((r) => direction(r.label, r.stops, {})) || [];
  }
  switch (city) {
    case 'istanbul': {
      const base = id === '19V-1' ? '19V' : id;
      const [times, stops] = await Promise.all([getStaticSchedules(base), getStaticRouteStops(base)]);
      const groups = new Map<string, Direction>();
      for (const t of times.data) {
        if (getIettServiceDisplayCode(t.SHATKODU, t.SGUZERAH) !== id) continue;
        const day = ({ C: 'Hafta içi', I: 'Cumartesi', P: 'Pazar' } as Record<string, string>)[t.SGUNTIPI];
        if (!day) continue;
        const key = t.SYON + '-' + t.SGUZERAH;
        const row: Direction = groups.get(key) ?? { name: t.GUZERGAH_ISARETI || t.SYON, stops: [], days: {} };
        (row.days[day] ??= []).push(t.DT);
        groups.set(key, row);
      }
      const rows = [...groups.values()];
      const patterns = getIett19vPatterns(id, times.data).filter((p) => p.displayCode === id);
      if (patterns.length || id === '19V-1') {
        return rows.concat(
          patterns.map((p) => ({ name: p.title, days: {}, stops: p.stops.map((s) => s.DURAKADI) })),
        );
      }
      const byDirection = new Map<string, string[]>();
      for (const stop of stops.data) {
        const label = stop.YON_ADI || stop.YON;
        const names = byDirection.get(label) ?? [];
        names.push(stop.DURAKADI);
        byDirection.set(label, names);
      }
      for (const [name, names] of byDirection) rows.push({ name, days: {}, stops: names });
      return rows;
    }
    case 'ankara': {
      const r = await getEgoBusLine(id);
      return r ? [direction('Kalkış', r.stops, week((await withEgoDepartures(r)).departures))] : [];
    }
    case 'izmir':
      return (await getEshotBusLine(id))?.directions.map(dated) || [];
    case 'konya':
      return (await getKonyaBusLine(id))?.directions.map(dated) || [];
    case 'adana':
      return (
        (await getAdanaBusLine(id))?.directions.map((d) =>
          direction(
            d.destination,
            d.stops,
            week([d.schedules.weekday, d.schedules.saturday, d.schedules.sunday].map((s) => s.map((t) => t.time))),
          ),
        ) || []
      );
    case 'gaziantep':
      return (await getGaziantepLine(id))?.directions.map(weekly) || [];
    case 'eskisehir':
      return (
        (await getEskisehirBusLine(id))?.directions.map((d) => ({
          name: d.name,
          stops: d.route,
          days: Object.fromEntries(d.schedules.map((s) => [s.label, s.departures.map((t) => t.time)])),
        })) || []
      );
    case 'kocaeli': {
      const data = await catalog('kocaeli');
      return (
        data.lines
          .find((l) => l.slug === id)
          ?.directions.map((d, i) =>
            weekly({ week: d.week, stops: d.ids.map((k) => data.stops[k]).filter(Boolean) }, i),
          ) || []
      );
    }
    default: {
      if (!isOperator(city)) return [];
      const [group, item] = id.split('-').map(Number);
      const row = (await catalog(city)).groups[group]?.items?.[item];
      return row?.directions?.map((d) => direction(d.label, d.points, week(d.week))) || [];
    }
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const city = params.get('city') || 'istanbul',
    mini = params.get('mode') === 'mini',
    id = params.get('id');
  if (
    !(
      ['istanbul', 'ankara', 'izmir', 'eskisehir', 'gaziantep', 'adana', 'konya'].includes(city) ||
      regions.some((r) => r.slug === city) ||
      minibusProvince(city)
    ) ||
    (id !== null && !/^[\p{L}\d][\p{L}\d._ -]{0,159}$/u.test(id))
  )
    return new Response(null, { status: 400 });
  try {
    const value = params.has('ferry')
      ? [...new Set((await getFerryCatalog()).data.lines.map((l) => l.route).filter((r) => r.includes('-')))]
      : params.has('calendar')
        ? ((await calendar(city)) ?? null)
        : id
          ? await details(city, id, mini)
          : await directory(city, mini);
    return Response.json(value, {
      headers: { 'Cache-Control': 'public, max-age=120, s-maxage=600, stale-while-revalidate=900' },
    });
  } catch {
    return Response.json(
      { error: 'Hat kaynağına ulaşılamadı.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
