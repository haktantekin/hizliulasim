import {
  isEskisehirLineSlug, type EskisehirBusDetail, type EskisehirBusDirection, type EskisehirBusLine, type EskisehirMapRoute,
} from './eskisehirBus.ts';
import { decodeGooglePolyline } from './transit/walking-route.ts';
import { createVersionedBusSnapshotReader, isBusSnapshotRecord as isRecord } from './versionedBusSnapshot.ts';

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isSourceUrl(value: unknown, id: string): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash
      && (url.hostname === 'www.eskisehir.bel.tr' || url.hostname === 'eskisehir.bel.tr')
      && url.pathname === '/ulasim-hizmetleri-otobus-saatleri-dvm.php'
      && url.searchParams.size === 2 && url.searchParams.get('otobus_hat_id') === id
      && url.searchParams.get('menu_id') === '57';
  } catch {
    return false;
  }
}

function isLine(value: unknown): value is EskisehirBusLine {
  return isRecord(value) && typeof value.id === 'string' && /^\d{1,10}$/.test(value.id)
    && hasText(value.code) && typeof value.slug === 'string' && isEskisehirLineSlug(value.slug)
    && (value.color === null || hasText(value.color)) && hasText(value.name) && isSourceUrl(value.sourceUrl, value.id);
}

function isServiceDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

function isDirection(value: unknown): value is EskisehirBusDirection {
  return isRecord(value) && (value.id === 'outbound' || value.id === 'return') && hasText(value.name)
    && Array.isArray(value.route) && value.route.every(hasText)
    && Array.isArray(value.schedules) && value.schedules.every(schedule => isRecord(schedule) && hasText(schedule.label)
      && Array.isArray(schedule.departures) && schedule.departures.every(departure => isRecord(departure)
        && typeof departure.time === 'string' && /^(?:[0-3]\d|4[0-7]):[0-5]\d$/.test(departure.time)
        && (departure.note === null || hasText(departure.note))));
}

function isMapRoute(value: unknown): value is EskisehirMapRoute {
  if (!isRecord(value) || !hasText(value.id) || !/^[1-9]\d*$/.test(value.id)
    || (value.direction !== 'outbound' && value.direction !== 'return')
    || !hasText(value.origin) || !hasText(value.destination) || typeof value.variant !== 'string'
    || !hasText(value.polyline) || !Array.isArray(value.stops) || value.stops.length < 2 || value.stops.length > 1000) {
    return false;
  }
  const track = decodeGooglePolyline(value.polyline);
  if (!track.every(([lat, lng]) => lat >= 38.5 && lat <= 40.6 && lng >= 29 && lng <= 33)) return false;
  let index = 0;
  for (const stop of value.stops) {
    if (!isRecord(stop) || !hasText(stop.id) || !/^[1-9]\d*$/.test(stop.id) || !hasText(stop.name)
      || (stop.code !== undefined && !hasText(stop.code))
      || typeof stop.latitude !== 'number' || typeof stop.longitude !== 'number') return false;
    while (index < track.length && (Math.abs(track[index][0] - stop.latitude) > 0.000011
      || Math.abs(track[index][1] - stop.longitude) > 0.000011)) index++;
    if (index === track.length) return false;
    index++;
  }
  return true;
}

function isDetail(value: unknown): value is EskisehirBusDetail {
  return isRecord(value) && (value.updatedAt === null || isServiceDate(value.updatedAt))
    && Array.isArray(value.notes) && value.notes.every(hasText)
    && Array.isArray(value.directions) && value.directions.length > 0 && value.directions.every(isDirection)
    && new Set(value.directions.map(({ id }) => id)).size === value.directions.length
    && (value.mapRoutes === undefined || (Array.isArray(value.mapRoutes) && value.mapRoutes.every(isMapRoute)
      && new Set(value.mapRoutes.map(({ id }) => id)).size === value.mapRoutes.length))
    && isLine(value);
}

export function createEskisehirSnapshotReader(readBytes: (file: string) => Promise<Buffer>) {
  const readPackage = createVersionedBusSnapshotReader({
    readBytes,
    versionPattern: /^eskisehir-[0-9a-f]{32}$/,
    isLineCode: isEskisehirLineSlug,
    source: 'Eskişehir otobüsleri',
  });

  return {
    directory: () => readPackage(async ({ load, directoryHash, lineHashes }) => {
      const lines = await load('directory.json', directoryHash);
      if (!Array.isArray(lines) || !lines.every(isLine) || lines.length !== Object.keys(lineHashes).length
        || new Set(lines.map(({ slug }) => slug)).size !== lines.length
        || new Set(lines.map(({ id }) => id)).size !== lines.length
        || !lines.every(({ slug }) => Object.hasOwn(lineHashes, slug))) {
        throw new Error('Eskişehir CMS hat kataloğu geçersiz.');
      }
      return lines;
    }),
    async line(slug: string): Promise<EskisehirBusDetail | null> {
      if (!isEskisehirLineSlug(slug)) return null;
      return readPackage(async ({ slot, load, lineHashes }) => {
        if (!Object.hasOwn(lineHashes, slug)) {
          if (slot === 'previous') throw new Error('Eskişehir hattı etkin paketten doğrulanamadı.');
          return null;
        }
        const detail = await load(`lines/${slug}.json`, lineHashes[slug]);
        if (!isDetail(detail) || detail.slug !== slug) {
          throw new Error('Eskişehir CMS hat detayı geçersiz.');
        }
        return detail;
      });
    },
  };
}
