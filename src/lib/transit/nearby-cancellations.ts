import type { IettAlertsResult } from '../../services/iett-alerts.ts';
import { normalizeIettStaticCode } from '../iett-static/contracts.ts';
import type { NearbyCancellation } from './nearby-departures-contract.ts';

const minuteMs = 60_000;
const maxSnapshotAgeMs = 10 * minuteMs;
const maxSnapshotLeadMs = 30_000;
const recentCancellationMs = 30 * minuteMs;
const upcomingCancellationMs = 90 * minuteMs;
const istanbulDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
});
const recordedClock = /^Kay[ıi]t Saati:\s*([01]\d|2[0-3]):([0-5]\d)$/iu;
const datedRecord = /^(\d{2})\.(\d{2})\.(\d{4})\s+([01]\d|2[0-3]):([0-5]\d)$/u;
const recordedSnapshot = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u;
const clock = '(?:[01]\\d|2[0-3]):[0-5]\\d';
const cancellationVerb = 'yap[ıi]lamayacakt[ıi]r';
const scheduledCancellation = new RegExp(
  `^(.+?)(?:\\s+|['’]\\s*)d[ae]n Saat (${clock})(?:\\s+|['’]\\s*)d[ae] hareket etmesi planlanan seferimiz (?:[çc]e[şs]itli nedenlerle )?${cancellationVerb}\\.?$`,
  'iu',
);
const departureCancellation = new RegExp(
  `^(.+?) kalk[ıi][şs]l[ıi] (${clock}(?:,\\s*${clock})*) sefer(?:i|leri) ${cancellationVerb}\\.?$`,
  'iu',
);

function localDate(instant: number): string {
  const { year, month, day } = Object.fromEntries(istanbulDate.formatToParts(instant)
    .map(({ type, value }) => [type, value]));
  return `${year}-${month}-${day}`;
}

function recordedAt(value: string, day: string): number {
  const time = recordedClock.exec(value);
  if (time) return Date.parse(`${day}T${time[1]}:${time[2]}:00+03:00`);
  const dated = datedRecord.exec(value);
  if (dated && `${dated[3]}-${dated[2]}-${dated[1]}` === day) {
    return Date.parse(`${day}T${dated[4]}:${dated[5]}:00+03:00`);
  }
  return Number.NaN;
}

export function currentNearbyAlertsTime(alerts: IettAlertsResult, now: Date): number | null {
  const currentTime = now.getTime();
  const fetchedAtText = alerts.metadata.fetchedAt;
  const fetchedAt = recordedSnapshot.test(fetchedAtText) ? Date.parse(fetchedAtText) : Number.NaN;
  if (alerts.metadata.source !== 'current' || !Number.isFinite(currentTime) || !Number.isFinite(fetchedAt)
    || fetchedAt < currentTime - maxSnapshotAgeMs || fetchedAt > currentTime + maxSnapshotLeadMs) return null;

  // The source commonly publishes only a clock. A fetch from yesterday or an unelapsed clock cannot date that record.
  return localDate(fetchedAt) === localDate(currentTime) ? fetchedAt : null;
}

/** These trusted operator notices describe origin departures within 30 minutes past or 90 minutes ahead. */
export function getNearbyTripCancellations(
  alerts: IettAlertsResult,
  now: Date,
  lineCodes: ReadonlySet<string>,
): NearbyCancellation[] {
  const fetchedAt = currentNearbyAlertsTime(alerts, now);
  if (fetchedAt === null) return [];
  const currentTime = now.getTime();
  const day = localDate(currentTime);

  const normalizedLines = new Set([...lineCodes].map(normalizeIettStaticCode));
  const cancellations = new Map<string, NearbyCancellation>();
  for (const alert of alerts.data) {
    const lineCode = normalizeIettStaticCode(alert.HATKODU);
    if (lineCode === null || lineCode === 'GENEL' || !normalizedLines.has(lineCode)
      || alert.TIP.toLocaleLowerCase('tr-TR') !== 'sefer') continue;

    const noticeTime = recordedAt(alert.GUNCELLEME_SAATI, day);
    if (!Number.isFinite(noticeTime) || noticeTime > fetchedAt || noticeTime > currentTime) continue;

    const message = alert.MESAJ.trim();
    const match = scheduledCancellation.exec(message) ?? departureCancellation.exec(message);
    if (!match) continue;
    const origin = match[1].trim();
    if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .()/'’\-]{0,119}$/u.test(origin)
      || /(?:^|\s)(?:bug[üu]n|yar[ıi]n|d[üu]n)(?:\s|$)|\d{2}[./]\d{2}[./]\d{4}/iu.test(origin)) continue;

    for (const time of match[2].split(',').map((entry) => entry.trim())) {
      const scheduledTime = Date.parse(`${day}T${time}:00+03:00`);
      if (scheduledTime < currentTime - recentCancellationMs || scheduledTime > currentTime + upcomingCancellationMs) continue;
      const scheduledAt = new Date(scheduledTime).toISOString();
      const identity = JSON.stringify([lineCode, origin.toLocaleUpperCase('tr-TR'), scheduledAt]);
      const sourceUrl = alert.KAYNAK_URL;
      if (!cancellations.has(identity) || (sourceUrl && !cancellations.get(identity)?.sourceUrl)) {
        cancellations.set(identity, { lineCode, origin, scheduledAt, message, sourceUrl });
      }
    }
  }

  return [...cancellations.values()].sort((first, second) => first.scheduledAt.localeCompare(second.scheduledAt));
}
