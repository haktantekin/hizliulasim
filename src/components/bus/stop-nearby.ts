import type { IETTDurak } from '../../types/iett.ts';
import type { MetroSnapshot } from '../../lib/metroSnapshot.ts';
import type { Coordinate, TransitStop } from '../../lib/transit/contracts.ts';
import type { TransitMapPoint } from '../../lib/transit/points.ts';
import { BROKEN_DURAK_SLUGS } from '../../broken-redirects.ts';
import { guideName } from '../../lib/articlePublication.ts';
import { metroLinePath } from '../../lib/metroRoutes.ts';
import { buildDurakSlug, slugify } from '../../lib/slugify.ts';
import { repairTurkishMojibake } from '../../lib/textEncoding.ts';
import { haversineDistanceMeters } from '../../lib/transit/distance.ts';
import { coordinatesInRouteSearchArea } from '../../lib/transit/route-search-area.ts';
import { findNearbyStops, getStopGridCell } from '../../lib/transit/spatial.ts';

type Stop = Pick<IETTDurak, 'SDPICARETNO' | 'SDURAKADI' | 'YKOORDINATI' | 'XKOORDINATI'>;
type NearbyItem = { label: string; href: string; meters: number; badge?: string };
const nearbyRadius = 800;

// Only confirmed platforms on the end-to-end 34G route count as Metrobüs.
// A regular bus stop with “Metrobüs” in the name is not proof of a platform.
export function buildNearbyBusIndex(stops: readonly Stop[], metrobusCodes: ReadonlySet<string>) {
  const grid: Record<string, TransitStop[]> = {};
  const metrobus: TransitStop[] = [];
  for (const { SDPICARETNO: code, SDURAKADI, YKOORDINATI: latitude, XKOORDINATI: longitude } of stops) {
    if (!/^\d{1,12}$/u.test(code) || !coordinatesInRouteSearchArea(latitude, longitude)) continue;
    const name = repairTurkishMojibake(SDURAKADI).trim();
    if (!slugify(name) || BROKEN_DURAK_SLUGS.has(buildDurakSlug(name, code))) continue;
    const stop = { stopId: code, stopCode: code, name, latitude, longitude };
    if (metrobusCodes.has(code)) metrobus.push(stop);
    else {
      const cell = getStopGridCell([latitude, longitude]);
      if (cell) (grid[cell] ??= []).push(stop);
    }
  }
  return { grid, metrobus };
}

function stopLink(stop: TransitStop) {
  return '/otobus-duraklari/' + buildDurakSlug(stop.name, stop.stopId);
}

function closest(items: NearbyItem[], limit: number) {
  const seen = new Set<string>();
  const result: NearbyItem[] = [];
  for (const item of items.sort((a, b) => a.meters - b.meters || a.href.localeCompare(b.href))) {
    const key = item.badge === 'Metrobüs' ? item.label : item.href;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (result.length === limit) break;
  }
  return result;
}

export function nearbyStopDetails(
  stop: Stop, busIndex?: ReturnType<typeof buildNearbyBusIndex>,
  metro?: Pick<MetroSnapshot, 'lines' | 'stations'>, points: readonly TransitMapPoint[] = [],
) {
  const origin: Coordinate = [stop.YKOORDINATI, stop.XKOORDINATI];
  const buses: NearbyItem[] = [];
  const transfers: NearbyItem[] = [];
  const guides: NearbyItem[] = [];
  if (!coordinatesInRouteSearchArea(...origin)) return { buses, transfers, guides };

  const add = (list: NearbyItem[], coords: Coordinate, label: string, href: string, badge?: string) => {
    if (!label || !coordinatesInRouteSearchArea(...coords)) return;
    const meters = haversineDistanceMeters(origin, coords);
    if (meters <= nearbyRadius) list.push({ label, href, meters: Math.round(meters), badge });
  };

  if (busIndex) {
    const nearby = findNearbyStops(origin, busIndex.grid, {
      include: row => row.stopId !== stop.SDPICARETNO, radiusMeters: 350, maxCandidates: 4,
    });
    for (const { stop: row, distanceMeters } of nearby) {
      buses.push({ label: row.name, badge: row.stopId, href: stopLink(row), meters: Math.round(distanceMeters) });
    }
    for (const row of busIndex.metrobus) {
      if (row.stopId !== stop.SDPICARETNO) {
        add(transfers, [row.latitude, row.longitude], row.name, stopLink(row), 'Metrobüs');
      }
    }
  }

  if (metro) {
    const active = new Map(metro.lines.filter(line => line.IsActive).map(line => [line.Id, line.Name]));
    for (const station of metro.stations) {
      const code = active.get(station.LineId);
      // The CMS uses null for an unspecified station status, even on active lines.
      if (!code || station.IsActive === false || !station.DetailInfo) continue;
      const { Latitude, Longitude } = station.DetailInfo;
      const coords: Coordinate = [Number(String(Latitude).replace(',', '.')), Number(String(Longitude).replace(',', '.'))];
      add(transfers, coords, station.Description?.trim() || station.Name.trim(), metroLinePath(code), code);
    }
  }

  for (const { name, href, latitude, longitude } of points) {
    // Only use published guide URLs from the site's map, never guess a slug.
    if (!href || !/^\/ulasim-rehberi\/(?:[a-z0-9_-]+\/)?(?:[a-z0-9_-]|%[0-9a-f]{2})+$/iu.test(href)
      || /^\/ulasim-rehberi\/(?:ilceler|iller)\//u.test(href)) continue;
    const label = guideName(name).replace(/\s+nerede\?.*$/iu, '').trim();
    if (href.endsWith('-marmaray-istasyonu')) {
      add(transfers, [latitude, longitude], label.replace(/\s+Marmaray İstasyonu$/iu, ''), href, 'Marmaray');
    } else {
      add(guides, [latitude, longitude], label, href);
    }
  }
  return { buses, transfers: closest(transfers, 5), guides: closest(guides, 4) };
}
