import { buildDurakSlug } from '../slugify.ts';
import type { NearbyLiveArrival } from './nearby-departures-contract.ts';

export const alertMinutes = [5, 10, 15] as const;
export type AlertMinutes = typeof alertMinutes[number];
export type StopRule = {
  stopCode: string;
  lineCode: string;
  minutes: AlertMinutes;
  weekdays: { start: string; end: string } | null;
};
export type ArrivalTrack = { direction: string; eta: number; sent: boolean; seen: number };
export type LiveBoard = { updatedAt: string; arrivals: NearbyLiveArrival[] };
const minute = 60_000;
const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;

export function validStopRule(data: unknown): data is StopRule {
  if (!data || typeof data !== 'object') return false;
  const { stopCode, lineCode, minutes, weekdays } = data as StopRule;
  return typeof stopCode === 'string' && /^\d{1,12}$/u.test(stopCode)
    && typeof lineCode === 'string' && /^[0-9A-ZÇĞİÖŞÜ-]{1,32}$/u.test(lineCode)
    && alertMinutes.includes(minutes)
    && (weekdays === null || (!!weekdays && typeof weekdays.start === 'string' && typeof weekdays.end === 'string'
      && clockPattern.test(weekdays.start) && clockPattern.test(weekdays.end) && weekdays.start < weekdays.end));
}

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function inAlertWindow(rule: StopRule, now: number): boolean {
  if (!rule.weekdays) return true;
  const values = Object.fromEntries(clock.formatToParts(now).map(part => [part.type, part.value]));
  const time = values.hour + ':' + values.minute;
  return !['Sat', 'Sun'].includes(values.weekday) && time >= rule.weekdays.start && time < rule.weekdays.end;
}

// İETT publishes direction + ETA but no stable vehicle identifier. Match the
// closest pairs first, one-to-one, so nearby buses don't suppress one another.
export function matchApproaches(rule: StopRule, board: LiveBoard, previous: ArrivalTrack[], now: number) {
  const age = now - Date.parse(board.updatedAt);
  if (!Number.isFinite(age) || age < -5000 || age > minute || !inAlertWindow(rule, now)) return null;
  const old = previous.filter(row => row.seen >= now - 4 * minute && row.eta > now - 2 * minute);
  const current = board.arrivals.filter(row => row.lineCode === rule.lineCode)
    .map(row => ({ direction: row.direction, eta: Date.parse(row.estimatedAt), sent: false, seen: now }))
    .filter(row => row.eta > now && row.eta <= now + 60 * minute)
    .sort((a, b) => a.eta - b.eta);
  const pairs = current.flatMap(row => old.flatMap(prior => {
    const difference = Math.abs(prior.eta - row.eta);
    return prior.direction === row.direction && difference <= 3 * minute ? [{ prior, row, difference }] : [];
  })).sort((a, b) => a.difference - b.difference);
  const used = new Set<ArrivalTrack>();
  for (const { prior, row } of pairs) {
    if (used.has(prior) || used.has(row)) continue;
    used.add(prior);
    used.add(row);
    row.sent = prior.sent;
  }
  const due = current.filter(row => !row.sent && row.eta - now <= rule.minutes * minute);
  return {
    due: rule.weekdays ? due : due.slice(0, 1),
    tracks: [...current, ...old.filter(row => row.sent && !used.has(row))],
  };
}

export function approachMessage(rule: StopRule, name: string, row: ArrivalTrack, now: number) {
  const minutes = Math.ceil((row.eta - now) / minute);
  return {
    title: rule.lineCode + ' · ' + name,
    body: row.direction + ' yönündeki otobüs yaklaşık ' + minutes + ' dakika içinde durakta.',
    url: '/otobus-duraklari/' + buildDurakSlug(name, rule.stopCode),
    tag: [rule.stopCode, rule.lineCode, row.direction, row.eta].join('-'),
    eta: row.eta,
  };
}
