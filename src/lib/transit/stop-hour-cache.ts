import { unstable_cache } from 'next/cache';
import { SnapshotCache } from './snapshot-cache.ts';
import type { HourCache } from './stop-hours.ts';

// Only immutable, completely validated timetable projections. No request coordinates,
// alerts, token, current time or rendered departure boards enter either cache.
const recent = new SnapshotCache<string>(6, 16 * 1024 * 1024);

export const sharedStopHour: HourCache = async (key, build) => {
  const hit = recent.get(key);
  if (hit) return hit;
  const value = await unstable_cache(() => build(), ['stop-hour-br-v1', key], { revalidate: false })();
  recent.set(key, value, value.length * 2 + 256);
  return value;
};
