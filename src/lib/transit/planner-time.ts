import { MAX_ROUTE_DEPARTURE_AHEAD_MS } from './iso-time.ts';

const minute = 60_000;
const localMinutePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;
const inputClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul', calendar: 'gregory', numberingSystem: 'latn',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const displayClock = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function formatIstanbulTimeInput(instant: number): string {
  const { year, month, day, hour, minute } = Object.fromEntries(
    inputClock.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  return `${year.padStart(4, '0')}-${month}-${day}T${hour}:${minute}`;
}

function wallClockAsUtc(value: string): number {
  return Date.parse(`${value}:00Z`);
}

function istanbulOffset(instant: number): number {
  return wallClockAsUtc(formatIstanbulTimeInput(instant)) - instant;
}

export function parseIstanbulTimeInput(value: string): number | undefined {
  if (!localMinutePattern.test(value)) return undefined;
  const wallClock = wallClockAsUtc(value);
  if (!Number.isFinite(wallClock)) return undefined;
  const approximate = wallClock - istanbulOffset(wallClock);
  if (!Number.isFinite(approximate)) return undefined;
  const instant = wallClock - istanbulOffset(approximate);
  return Number.isFinite(instant) && formatIstanbulTimeInput(instant) === value ? instant : undefined;
}

export function getArrivalInputError(arrival: number | undefined, now?: number): string | undefined {
  if (arrival === undefined) return 'Varış tarihi ve saati seçin.';
  if (now !== undefined && arrival <= now) return 'Varış saati gelecekte olmalı.';
  if (now !== undefined && arrival > now + MAX_ROUTE_DEPARTURE_AHEAD_MS) return 'En fazla 7 gün sonrası için rota arayabilirsiniz.';
}

export function getArrivalTimeInputBounds(now: number) {
  return {
    min: formatIstanbulTimeInput(Math.floor(now / minute) * minute + minute),
    max: formatIstanbulTimeInput(now + MAX_ROUTE_DEPARTURE_AHEAD_MS),
  };
}

export function formatIstanbulPlannerTime(value: string): string {
  return displayClock.format(Date.parse(value));
}
