import type { IETTPlanlananSefer } from '../../types/iett.ts';
import { getIettServiceDisplayCode, isIettRouteDirection } from '../../lib/iett-route-variant-codes.ts';
import { repairTurkishMojibake } from '../../lib/textEncoding.ts';
import { isServiceDate } from '../../lib/transit/iso-time.ts';
import { parseIstanbulTimeInput } from '../../lib/transit/planner-time.ts';

type NightSchedule = { last: number | null; night: number[]; next: number | null };
const minute = 60_000;
const day = 1440 * minute;
const dayTypes = ['P', 'C', 'C', 'C', 'C', 'C', 'I'];
const name = (value: string) => repairTurkishMojibake(value).trim().replace(/\s+/gu, ' ').toLocaleUpperCase('tr-TR');

// The 34G night pattern lacks a headsign. Its verified transit stop sequence
// runs from Söğütlüçeşme (900011) to B.SONDURAK (900441). Never infer other
// missing destinations just from the direction letter.
const return34G = 'b57a1f8f03fda59d09c5a524a55a58c2c37687d887cad3afbb518585373c581e';

// Times are planned departures at the line origin. nightDate is the evening
// in Istanbul. The early-morning window belongs to the following civil date.
export function nightSchedule(
  code: string, direction: string, schedules: readonly IETTPlanlananSefer[], nightDate: string, terminal: string,
): NightSchedule {
  const result: NightSchedule = { last: null, night: [], next: null };
  const target = name(terminal);
  if (!target || !code || !isIettRouteDirection(direction) || !isServiceDate(nightDate)) return result;

  // Use UTC for civil-date arithmetic only. As in service-calendar.ts, GTFS
  // seconds are measured from the service date's local noon minus 12 hours.
  const evening = Date.parse(nightDate + 'T00:00:00Z');
  const serviceDates = [-1, 0, 1].map(offset => {
    const date = new Date(evening + offset * day);
    const iso = date.toISOString().slice(0, 10);
    const noon = parseIstanbulTimeInput(iso + 'T12:00');
    return { iso, weekday: dayTypes[date.getUTCDay()], anchor: (noon ?? NaN) - day / 2, offset };
  });
  const tomorrow = serviceDates[2].iso;
  const start = parseIstanbulTimeInput(tomorrow + 'T00:00');
  const five = parseIstanbulTimeInput(tomorrow + 'T05:00');
  if (start === undefined || five === undefined) return result;

  const night = new Set<number>();
  for (const row of schedules) {
    if (row.SYON !== direction || !row.SGUZERAH?.trim()
      || getIettServiceDisplayCode(row.SHATKODU, row.SGUZERAH) !== code
      || !/^(?:[0-6]\d|7[01]):[0-5]\d$/u.test(row.DT)) continue;
    const destination = row.GUZERGAH_ISARETI?.trim() ||
      (code === '34G' && direction === 'G' && row.SGUZERAH === return34G ? 'B.SONDURAK' : '');
    if (destination !== terminal && name(destination) !== target) continue;
    const elapsed = (Number(row.DT.slice(0, 2)) * 60 + Number(row.DT.slice(3))) * minute;
    // Weekdays can repeat. A 24:10 service and a 00:10 service may describe
    // the very same departure, so deduplicate by absolute time.
    for (const { weekday, anchor, offset } of serviceDates) {
      if (weekday !== row.SGUNTIPI || !Number.isFinite(anchor)) continue;
      const instant = anchor + elapsed;
      if (offset === 0 && (result.last === null || instant > result.last)) result.last = instant;
      if (instant >= start && instant < five) night.add(instant);
      if (instant >= five && instant < start + day && (result.next === null || instant < result.next)) result.next = instant;
    }
  }
  result.night = Array.from(night).sort((a, b) => a - b);
  return result;
}
