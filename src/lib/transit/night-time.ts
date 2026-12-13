import { formatIstanbulTimeInput, parseIstanbulTimeInput } from './planner-time.ts';
import { MAX_ROUTE_DEPARTURE_AHEAD_MS } from './iso-time.ts';

const minute = 60_000;
export const nightHorizonMs = 150 * minute;

export function isNightDeparture(ms: number) {
  const hour = Number(formatIstanbulTimeInput(ms).slice(11, 13));
  return hour >= 18 || hour < 5;
}

// Treat 00:00–04:59 as the continuation of the previous evening in Istanbul.
// This also keeps Friday night's last trip distinct from Saturday night's.
export function eveningDate(ms: number) {
  return formatIstanbulTimeInput(ms - 5 * 60 * minute).slice(0, 10);
}

export function getNightInputError(ms: number | undefined, now: number) {
  if (ms === undefined) return 'Çıkış tarihini ve saatini seçin.';
  if (ms <= now) return 'Bu saat geçti. Daha ileri bir çıkış saati seçin.';
  if (ms > now + MAX_ROUTE_DEPARTURE_AHEAD_MS) return 'En fazla 7 gün sonrası için arama yapabilirsiniz.';
  if (!isNightDeparture(ms)) return 'İstanbul saatiyle 18.00 ile ertesi gün 04.59 arasında bir saat seçin.';
}

export function afterLastDeparture(last: number | null, now: number) {
  if (last === null) return;
  const after = last + minute;
  if (!getNightInputError(after, now) && eveningDate(last) === eveningDate(after)) return after;
}

export function defaultNightDeparture(now: number, last: number | null) {
  const soon = Math.floor(now / minute) * minute + 2 * minute;
  if (isNightDeparture(soon)) return soon;
  const after = afterLastDeparture(last, now);
  const one = oneAfterMidnight(eveningDate(soon));
  return after && after <= one && eveningDate(after) === eveningDate(soon) ? after : one;
}

export function oneAfterMidnight(date: string) {
  return parseIstanbulTimeInput(date + 'T18:00')! + 7 * 60 * minute;
}
