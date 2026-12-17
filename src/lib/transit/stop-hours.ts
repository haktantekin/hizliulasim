import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, brotliDecompress, constants } from 'node:zlib';
import type { TransitConnection } from './contracts.ts';
import { scheduledBuckets, validatedBoardings, type ScheduleBucket } from './router.ts';
import { serviceTimeToEpochMs } from './service-calendar.ts';
import { stopHourKey, type LoadedSnapshot } from './snapshot-source.ts';

const pack = promisify(brotliCompress);
const unpack = promisify(brotliDecompress);
const maxBytes = 12 * 1024 * 1024;
const maxEncoded = 1_900_000;
type Trip = [tripId: string, routeId: string, patternId: string, headsign: string];
interface Hour {
  trips: Trip[];
  // Alternating service-day seconds and trip references, in validated producer order.
  stops: Record<string, number[]>;
}

export interface Boarding {
  serviceDate: string;
  departureEpochMs: number;
  connection: Pick<TransitConnection, 'fromStopId' | 'tripId' | 'routeId' | 'patternId' | 'headsign'>;
}

export type HourCache = (key: string, build: () => Promise<string>) => Promise<string>;
export type HourSource = 'shared' | 'built' | 'direct';

const digest = (key: string, bytes: Buffer) => createHash('sha256').update(key).update(bytes).digest('hex');

async function buildHour(snapshot: LoadedSnapshot, bucket: ScheduleBucket, checkTime: () => void): Promise<Hour | null> {
  const trips: Trip[] = [];
  const stops: Hour['stops'] = Object.create(null);
  const ids = new Map<string, number>();
  let units = 0;
  for await (const batch of validatedBoardings(snapshot, bucket, checkTime)) {
    for (const row of batch) {
      // Do not assume that headsign or pattern is constant across a trip.
      const trip: Trip = [row.tripId, row.routeId, row.patternId, row.headsign];
      const key = JSON.stringify(trip);
      let index = ids.get(key);
      if (index === undefined) {
        index = trips.length;
        ids.set(key, index);
        trips.push(trip);
        units += key.length;
      }
      if (!stops[row.fromStopId]) {
        stops[row.fromStopId] = [];
        units += row.fromStopId.length;
      }
      stops[row.fromStopId].push(row.departure, index);
      units += 16;
      // Oversize sources use the original bounded scan. No partial index is ever served.
      if (units > maxBytes) return null;
    }
  }
  return { trips, stops };
}

class SkipCache extends Error {}

async function readHour(snapshot: LoadedSnapshot, bucket: ScheduleBucket, checkTime: () => void,
  cache: HourCache, report?: (source: HourSource) => void): Promise<Hour | null> {
  checkTime();
  const key = stopHourKey(snapshot, bucket.path);
  let built: Hour | null | undefined;
  let started = false;
  try {
    const encoded = await cache(key, async () => {
      started = true;
      built = await buildHour(snapshot, bucket, checkTime);
      if (!built) throw new SkipCache();
      const raw = Buffer.from(JSON.stringify(built));
      if (raw.length > maxBytes) throw new SkipCache();
      const compressed = await pack(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
      checkTime();
      const value = digest(key, compressed) + compressed.toString('base64');
      if (value.length > maxEncoded) throw new SkipCache();
      return value;
    });
    checkTime();
    if (built) {
      report?.('built');
      return built;
    }
    if (typeof encoded !== 'string' || encoded.length > maxEncoded) throw new SkipCache();
    const compressed = Buffer.from(encoded.slice(64), 'base64');
    if (digest(key, compressed) !== encoded.slice(0, 64)) throw new SkipCache();
    const raw = await unpack(compressed, { maxOutputLength: maxBytes });
    checkTime();
    const hour = JSON.parse(raw.toString('utf8')) as Hour;
    report?.('shared');
    return hour;
  } catch (error) {
    checkTime();
    // Propagate a real source failure. A cache failure alone cannot take down the board.
    if (started && built === undefined) throw error;
    report?.('direct');
    return built ?? null;
  }
}

// A class shares one calendar. Selection checks that calendar for each service date, including
// overnight carry-over, before reading a date-independent index of service-day seconds.
export async function* indexedBoardings(snapshot: LoadedSnapshot, stopId: string, from: Date, until: Date,
  checkTime: () => void, readBucket: (startsAt: number) => boolean, cache: HourCache,
  report?: (source: HourSource) => void): AsyncGenerator<Boarding> {
  const start = from.getTime();
  const end = until.getTime();
  for (const bucket of scheduledBuckets(snapshot.manifest, start, end, checkTime)) {
    checkTime();
    if (!readBucket(bucket.startEpochMs)) break;
    const hour = await readHour(snapshot, bucket, checkTime, cache, report);
    if (!hour) {
      for await (const batch of validatedBoardings(snapshot, bucket, checkTime)) {
        for (const row of batch) {
          if (row.fromStopId !== stopId) continue;
          const departureEpochMs = serviceTimeToEpochMs(bucket.day, row.departure);
          if (departureEpochMs >= start && departureEpochMs <= end) {
            yield { connection: row, serviceDate: bucket.day.serviceDate, departureEpochMs };
          }
        }
      }
      continue;
    }
    if (!Object.hasOwn(hour.stops, stopId)) continue;
    const entries = hour.stops[stopId];
    for (let i = 0; i < entries.length; i += 2) {
      checkTime();
      const departureEpochMs = serviceTimeToEpochMs(bucket.day, entries[i]);
      if (departureEpochMs < start || departureEpochMs > end) continue;
      const [tripId, routeId, patternId, headsign] = hour.trips[entries[i + 1]];
      yield { serviceDate: bucket.day.serviceDate, departureEpochMs,
        connection: { fromStopId: stopId, tripId, routeId, patternId, headsign } };
    }
  }
}

export async function prepareStopHours(snapshot: LoadedSnapshot, now: Date, checkTime: () => void, cache: HourCache) {
  const counts = { shared: 0, built: 0, direct: 0 };
  // At :10 each hour prepare the next two hours as well. This covers the 90-minute
  // departure window until the next run. The caller cannot select a date or stop.
  const start = now.getTime();
  for (const bucket of scheduledBuckets(snapshot.manifest, start, start + 150 * 60_000, checkTime)) {
    await readHour(snapshot, bucket, checkTime, cache, source => { counts[source]++; });
  }
  return counts;
}
