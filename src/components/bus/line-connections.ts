import type { IETTDurakDetay } from '../../types/iett.ts';
import type { MetroSnapshot } from '../../lib/metroSnapshot.ts';
import type { Coordinate } from '../../lib/transit/contracts.ts';
import type { TransitMapPoint } from '../../lib/transit/points.ts';
import { BROKEN_DURAK_SLUGS } from '../../broken-redirects.ts';
import { guideName } from '../../lib/articlePublication.ts';
import { metroLinePath } from '../../lib/metroRoutes.ts';
import { buildDurakSlug, slugify } from '../../lib/slugify.ts';
import { repairTurkishMojibake } from '../../lib/textEncoding.ts';
import { haversineDistanceMeters } from '../../lib/transit/distance.ts';
import { coordinatesInRouteSearchArea } from '../../lib/transit/route-search-area.ts';

type Metro = Pick<MetroSnapshot, 'lines' | 'stations'>;
type Destination = { label: string; href: string; badge?: string };
type AlightingStop = {
  direction: 'D' | 'G'; stopCode: string; stopName: string; stopOrder: number; stopHref: string;
};
export type LineConnection = Destination & AlightingStop & { meters: number };

const radius = 800;
const clean = (name: string) => repairTurkishMojibake(name).trim();

// Bound the HTML on long cross-city lines. Give each railway a chance to
// appear before adding more stations on the same line, then restore travel order.
export function nearestConnections(rows: readonly LineConnection[], direction: 'D' | 'G') {
  const sorted = rows.filter(row => row.direction === direction).sort((a, b) => a.meters - b.meters);
  const selected = new Set<LineConnection>();
  const badges = new Set<string>();
  for (const row of sorted) {
    if (selected.size === 6) break;
    if (row.badge && !badges.has(row.badge)) {
      badges.add(row.badge);
      selected.add(row);
    }
  }
  for (const row of sorted) {
    if (selected.size === 6) break;
    selected.add(row);
  }
  return [...selected].sort((a, b) => a.stopOrder - b.stopOrder || a.meters - b.meters);
}

// Use published guide links and active rail lines, as on the individual stop pages.
// Prepare the labels and coordinates once for the whole route.
function destinations(metro: Metro | undefined, points: readonly TransitMapPoint[]) {
  const rows: (Destination & { coords: Coordinate })[] = [];
  if (metro) {
    const active = new Map(metro.lines.filter(line => line.IsActive).map(line => [line.Id, line.Name]));
    for (const station of metro.stations) {
      const badge = active.get(station.LineId);
      if (!badge || station.IsActive === false || !station.DetailInfo) continue;
      const { Latitude, Longitude } = station.DetailInfo;
      const coords: Coordinate = [Number(String(Latitude).replace(',', '.')), Number(String(Longitude).replace(',', '.'))];
      const label = station.Description?.trim() || station.Name.trim();
      if (label && coordinatesInRouteSearchArea(...coords)) {
        rows.push({ coords, label, badge, href: metroLinePath(badge) });
      }
    }
  }
  for (const { name, href, latitude, longitude } of points) {
    if (!href || !/^\/ulasim-rehberi\/(?:[a-z0-9_-]+\/)?(?:[a-z0-9_-]|%[0-9a-f]{2})+$/iu.test(href)
      || /^\/ulasim-rehberi\/(?:ilceler|iller)\//u.test(href)
      || !coordinatesInRouteSearchArea(latitude, longitude)) continue;
    const title = guideName(name).replace(/\s+nerede\?.*$/iu, '').trim();
    const badge = href.endsWith('-marmaray-istasyonu') ? 'Marmaray' : undefined;
    const label = badge ? title.replace(/\s+Marmaray İstasyonu$/iu, '').trim() : title;
    if (label) rows.push({ coords: [latitude, longitude], label, href, badge });
  }
  return rows;
}

function alightingStops(stops: readonly IETTDurakDetay[], direction: 'D' | 'G') {
  const rows = stops.filter(stop => stop.YON === direction).sort((a, b) => a.SIRANO - b.SIRANO);
  const candidates: (AlightingStop & { coords: Coordinate })[] = [];
  // A stop list has no pattern ID. Don't merge branches when the direction is ambiguous.
  if (rows.some((row, i) => !Number.isSafeInteger(row.SIRANO) || row.SIRANO < 1
    || row.SIRANO === rows[i - 1]?.SIRANO || !row.YON_ADI.trim() || row.YON_ADI !== rows[0].YON_ADI)) return candidates;

  // You cannot alight at the starting platform. A later visit on a loop is valid.
  for (const row of rows.slice(1)) {
    const stopCode = row.DURAKKODU;
    const stopName = clean(row.DURAKADI);
    const coords: Coordinate = [row.YKOORDINATI, row.XKOORDINATI];
    if (!/^\d{1,12}$/u.test(stopCode) || !coordinatesInRouteSearchArea(...coords) || !slugify(stopName)) continue;
    const slug = buildDurakSlug(stopName, stopCode);
    if (!BROKEN_DURAK_SLUGS.has(slug)) {
      candidates.push({ direction, stopCode, stopName, stopOrder: row.SIRANO, stopHref: '/otobus-duraklari/' + slug, coords });
    }
  }
  return candidates;
}

export function lineConnections(
  stops: readonly IETTDurakDetay[],
  metro?: Metro,
  points: readonly TransitMapPoint[] = [],
) {
  const transfers: LineConnection[] = [];
  const guides: LineConnection[] = [];
  if (!stops.length || !stops[0].HATKODU.trim() || stops.some(s => s.HATKODU !== stops[0].HATKODU)) {
    return { transfers, guides };
  }

  const places = destinations(metro, points);
  for (const direction of ['D', 'G'] as const) {
    const candidates = alightingStops(stops, direction);
    if (!candidates.length) continue;
    const nearest = new Map<string, LineConnection>();
    for (const { coords, label, href, badge } of places) {
      // Stations along the same metro line share a page but have different names.
      const key = badge ? badge + ':' + label : href;
      for (const stop of candidates) {
        // One hundredth of a degree exceeds 800 m in both axes in the search area.
        if (Math.abs(stop.coords[0] - coords[0]) > 0.01 || Math.abs(stop.coords[1] - coords[1]) > 0.01) continue;
        const meters = haversineDistanceMeters(stop.coords, coords);
        const previous = nearest.get(key);
        if (meters > radius || (previous && (meters > previous.meters
          || (meters === previous.meters && stop.stopOrder >= previous.stopOrder)))) continue;
        const { stopCode, stopName, stopOrder, stopHref } = stop;
        nearest.set(key, { direction, stopCode, stopName, stopOrder, stopHref, label, href, badge, meters });
      }
    }
    for (const row of [...nearest.values()].sort((a, b) => a.stopOrder - b.stopOrder || a.meters - b.meters)) {
      (row.badge ? transfers : guides).push({ ...row, meters: Math.round(row.meters) });
    }
  }
  return { transfers, guides };
}
