import { normalizeIettStaticCode } from '../lib/iett-static/contracts.ts';
import { repairTurkishMojibake } from '../lib/textEncoding.ts';
import { decodeHtmlEntities } from '../lib/transit/alerts.ts';
import type { NearbyLiveArrival } from '../lib/transit/nearby-departures-contract.ts';

const endpoint = 'https://iett.istanbul/tr/RouteStation/GetStationInfo';
const maxBodyBytes = 128 * 1024;
const istanbulDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
});
const oneMinuteMs = 60_000;
const oneDayMs = 24 * 60 * oneMinuteMs;
const row = /<div\s+class="line-item">\s*<div\s+class="content">\s*<span>([^<]{1,100})<\/span>\s*<p>([^<]{1,512})<b>([^<]{1,100})<\/b>\s*<\/p>\s*<\/div>\s*<\/div>/gu;

function stationText(text: string): string {
  return repairTurkishMojibake(decodeHtmlEntities(text)).replace(/\s+/gu, ' ').trim();
}

type Timing = 'clock' | 'countdown';

export function parseIettStopArrivals(html: string, receivedAt: number, limit = 4, timing: Timing = 'clock'): NearbyLiveArrival[] {
  if (!html.includes('class="departure-times-header"') || !html.includes('class="line-list"')) {
    throw new Error('İETT durak yanıtı tanınmadı');
  }

  const { year, month, day } = Object.fromEntries(istanbulDay.formatToParts(receivedAt).map(({ type, value }) => [type, value]));
  const midnight = Date.parse(`${year}-${month}-${day}T00:00:00+03:00`);
  const rows = [...html.matchAll(row)];
  if (!rows.length && html.includes('class="content"')) throw new Error('İETT sefer satırı tanınmadı');
  const arrivals = new Map<string, NearbyLiveArrival>();
  for (const [, code, routeName, time] of rows) {
    const lineCode = normalizeIettStaticCode(stationText(code));
    // A B-marked row denotes an unstarted vehicle or a signal problem. Accept only
    // the unmarked clock and countdown form, and use both values to check freshness.
    const estimate = /^\(([01]\d|2[0-3]):([0-5]\d)\)\s+(\d{1,2})\s+dk$/u.exec(stationText(time));
    if (!lineCode || !estimate) continue;
    const minutes = Number(estimate[3]);
    if (minutes > 60) continue;
    const elapsed = (Number(estimate[1]) * 60 + Number(estimate[2])) * oneMinuteMs;
    const clock = midnight + elapsed;
    const expected = receivedAt + minutes * oneMinuteMs;
    const estimatedEpoch = clock + Math.round((expected - clock) / oneDayMs) * oneDayMs;
    // İETT reports HH:mm and a separate whole-minute countdown. For the
    // map compare like precision: seconds in our receipt time must not turn
    // a two-minute discrepancy into a rejected bus. Alerts retain the clock.
    const countdown = timing === 'countdown';
    const checkAt = countdown ? Math.floor(expected / oneMinuteMs) * oneMinuteMs : expected;
    if (estimatedEpoch + oneMinuteMs <= receivedAt || Math.abs(estimatedEpoch - checkAt) > 2 * oneMinuteMs) continue;

    const route = stationText(routeName);
    const direction = route.split(/\s+[-–]\s*/u).at(-1) || 'Yön bilgisi yok';
    const estimatedAt = new Date(countdown ? expected : estimatedEpoch).toISOString();
    arrivals.set(JSON.stringify([lineCode, direction, estimatedEpoch]), { lineCode, direction, estimatedAt });
  }

  return [...arrivals.values()].sort((a, b) => a.estimatedAt.localeCompare(b.estimatedAt)).slice(0, limit);
}

export async function fetchIettStopArrivals(stopCode: string, limit = 4, timing: Timing = 'clock'): Promise<{ updatedAt: string; arrivals: NearbyLiveArrival[] }> {
  const url = new URL(endpoint);
  url.searchParams.set('dcode', stopCode);
  url.searchParams.set('langid', '1');
  const response = await fetch(url, {
    cache: 'no-store',
    headers: { Accept: 'text/html' },
    redirect: 'error',
    signal: AbortSignal.timeout(6_000),
  });
  if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('text/html') || !response.body
    || Number(response.headers.get('content-length')) > maxBodyBytes) {
    await response.body?.cancel();
    throw new Error('İETT durak tahmini alınamadı');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let byteLength = 0;
  let html = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maxBodyBytes) {
        await reader.cancel();
        throw new Error('İETT durak yanıtı çok büyük');
      }
      html += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  html += decoder.decode();

  const receivedAt = Date.now();
  const serverTime = Date.parse(response.headers.get('date') ?? '');
  if (Number.isFinite(serverTime) && Math.abs(receivedAt - serverTime) > oneMinuteMs) {
    throw new Error('İETT durak yanıtı güncel değil');
  }
  return { updatedAt: new Date(receivedAt).toISOString(), arrivals: parseIettStopArrivals(html, receivedAt, limit, timing) };
}
