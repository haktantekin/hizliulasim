import type { NearbyLiveArrival, NearbyLiveStop } from '../../../lib/transit/nearby-departures-contract.ts';

import { matchingDepartures } from '../../../lib/transit/stop-directions.ts';

export type BoardLine = { lineCode: string; direction: string; way: 'D' | 'G'; pattern?: string };
export type Feed = Extract<NearbyLiveStop, { status: 'available' }>;
export const refreshMs = 60_000;
const valid = (row: NearbyLiveArrival | BoardLine) =>
  row &&
  typeof row.lineCode === 'string' &&
  typeof row.direction === 'string' &&
  !!row.direction.trim() &&
  !!row.lineCode.trim();

export function readBoard(data: Record<string, BoardLine[]>, code: string) {
  const rows = data?.[code];
  if (!Array.isArray(rows) || !rows.every((row) => valid(row) && ['D', 'G'].includes(row.way)))
    throw Error('Durak eşleşmedi.');
  return rows;
}

export function readFeed(data: { stops: NearbyLiveStop[] }, code: string): Feed {
  const board = data?.stops?.find((row) => row.stopCode === code);
  if (
    board?.status !== 'available' ||
    !Number.isFinite(Date.parse(board.updatedAt)) ||
    !Array.isArray(board.arrivals) ||
    !board.arrivals.every((row) => valid(row) && Number.isFinite(Date.parse(row.estimatedAt)))
  )
    throw Error('Tahmin alınamadı.');
  return board;
}

export function currentArrivals(feed: Feed, now: number) {
  const receivedAt = Date.parse(feed.updatedAt);
  const age = now - receivedAt;
  if (age < -15_000 || age >= 90_000) return null;
  // A device clock a fraction behind the server must not round a fresh
  // countdown up by a full minute on the first render.
  const asOf = Math.max(now, receivedAt);
  return feed.arrivals
    .map((row) => ({ ...row, minutes: Math.ceil((Date.parse(row.estimatedAt) - asOf) / 60_000) }))
    .filter((row) => row.minutes >= 0 && row.minutes <= 60)
    .sort((a, b) => a.minutes - b.minutes);
}

export function lineArrivals(rows: NonNullable<ReturnType<typeof currentArrivals>>, line: BoardLine) {
  return matchingDepartures(rows, line.direction).filter(row => row.lineCode === line.lineCode);
}
