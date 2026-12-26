import { createIettStaticService } from '../../services/iett-static.ts';
import { normalizeIettStaticCode } from '../../lib/iett-static/contracts.ts';
import {
  loadIettStaticDirectory, loadIettStaticLine, loadIettStaticStop, IettStaticSourceError,
} from '../../lib/iett-static/source.ts';
import { getIettServiceDisplayCode, iettHospitalVariantCode, iettHospitalVariantParentCode } from '../../lib/iett-route-variant-codes.ts';
import { buildDurakSlug } from '../../lib/slugify.ts';
import { officialLineGuides } from '../../lib/busDirectory.ts';
import type { IETTPlanlananSefer } from '../../types/iett.ts';

export const siteUrl = 'https://hizliulasim.com';

export function officialLineGuide(code: string) {
  const guide = officialLineGuides.find(item => item.code === code);
  if (!guide) return null;
  return {
    route: guide.name, note: guide.note, minutes: guide.minutes,
    url: 'https://iett.istanbul/RouteDetail?hkod=' + encodeURIComponent(code),
  };
}

export function routeCode(slug: string): string | null {
  try {
    const decoded = decodeURIComponent(slug).normalize('NFC').replace(/i\u0307/gu, 'İ');
    return decoded === decoded.trim() ? normalizeIettStaticCode(decoded) : null;
  } catch {
    return null;
  }
}

export function stopCode(slug: string): string | null {
  return /(?:^|-)(\d{1,12})$/u.exec(slug)?.[1] ?? null;
}

export function stopPath(stop: { SDURAKADI: string; SDPICARETNO: string }) {
  return '/otobus-duraklari/' + buildDurakSlug(stop.SDURAKADI, stop.SDPICARETNO);
}

// Each timetable repeats the same route and direction for many departures.
// Send the descriptive fields only once per service in the RSC payload.
function packSchedules(rows: IETTPlanlananSefer[]) {
  const groups = new Map<string, { first: IETTPlanlananSefer; rest: string[] }>();
  for (const row of rows) {
    const key = JSON.stringify([row.SYON, row.SGUNTIPI, row.SGUZERAH, row.GUZERGAH_ISARETI, row.SSERVISTIPI, row.HATADI]);
    const existing = groups.get(key);
    if (existing) existing.rest.push(row.DT);
    else groups.set(key, { first: row, rest: [] });
  }
  return [...groups.values()];
}

type Dependencies = {
  loadLine?: typeof loadIettStaticLine;
  loadStop?: typeof loadIettStaticStop;
  loadDirectory?: typeof loadIettStaticDirectory;
};

export async function readLinePage(code: string, deps: Dependencies = {}) {
  const sourceCode = code === iettHospitalVariantCode ? iettHospitalVariantParentCode : code;
  // Read and validate one shard. Metadata, departures and stops must share the same snapshot.
  const shard = (deps.loadLine ?? loadIettStaticLine)(sourceCode);
  const service = createIettStaticService({
    loadLine: () => shard, loadDirectory: deps.loadDirectory ?? loadIettStaticDirectory,
  });
  const { data: [line], metadata } = await service.getHatlar({ code: sourceCode });
  if (!line) {
    if (metadata.source === 'previous') throw new IettStaticSourceError('DATA_UNAVAILABLE');
    return null;
  }
  const [times, stops] = await Promise.all([service.getSchedules(sourceCode), service.getRouteStops(sourceCode)]);
  const hospital = code === iettHospitalVariantCode;
  const departures = hospital
    ? times.data.filter(row => getIettServiceDisplayCode(row.SHATKODU, row.SGUZERAH) === code)
    : times.data;
  if (hospital && !departures.length) {
    if (metadata.source === 'previous') throw new IettStaticSourceError('DATA_UNAVAILABLE');
    return null;
  }
  // Hospital stops come from the verified directed patterns, never the parent route.
  return { line, schedules: packSchedules(departures), stops: hospital ? [] : stops.data, freshness: metadata };
}

export async function readStopPage(code: string, deps: Dependencies = {}) {
  const shard = (deps.loadStop ?? loadIettStaticStop)(code);
  const service = createIettStaticService({
    loadStop: () => shard, loadDirectory: deps.loadDirectory ?? loadIettStaticDirectory,
  });
  const { data: stop, metadata } = await service.getStop(code);
  if (!stop) {
    if (metadata.source === 'previous') throw new IettStaticSourceError('DATA_UNAVAILABLE');
    return null;
  }
  const { data: lines } = await service.getLinesByStop(code);
  const name = stop.SDURAKADI.replace(/\s+durağ[ıi]$/iu, '');
  return { stop, name, lines, freshness: metadata };
}

export type LinePageData = NonNullable<Awaited<ReturnType<typeof readLinePage>>>;
export type StopPageData = NonNullable<Awaited<ReturnType<typeof readStopPage>>>;

export function busPageGraph(url: string, title: string, items: { label: string; href?: string }[],
  stop?: Pick<StopPageData['stop'], 'SDURAKADI' | 'SDPICARETNO' | 'YKOORDINATI' | 'XKOORDINATI'>) {
  const crumbs = [{ label: 'Ana Sayfa', href: '/' }, ...items];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage', '@id': url + '#webpage', name: title, url, inLanguage: 'tr-TR',
        isPartOf: { '@id': siteUrl + '/#website' }, breadcrumb: { '@id': url + '#breadcrumb' },
        ...(stop && { mainEntity: {
          '@type': 'BusStop', '@id': url + '#stop', name: stop.SDURAKADI, identifier: stop.SDPICARETNO, url,
          ...(stop.YKOORDINATI && stop.XKOORDINATI ? { geo: {
            '@type': 'GeoCoordinates', latitude: stop.YKOORDINATI, longitude: stop.XKOORDINATI,
          } } : {}),
        } }),
      },
      {
        '@type': 'BreadcrumbList', '@id': url + '#breadcrumb',
        itemListElement: crumbs.map(({ label, href }, i) => ({
          '@type': 'ListItem', position: i + 1, name: label, item: href ? siteUrl + href : url,
        })),
      },
    ],
  };
}
