import { gatewayRetryMs } from '../../../services/cms-post.ts';

const TRAFFIC_CURRENT_API =
  'https://api.ibb.gov.tr/tkmservices/api/TrafficData/v1/TrafficIndex';
const TRAFFIC_HISTORY_API =
  'https://api.ibb.gov.tr/tkmservices/api/TrafficData/v1/TrafficIndexHistory/24/H';

function parseXmlValue(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`));
  return match ? match[1] : '';
}

function parseArrayItems(xml: string): { index: number; date: string }[] {
  const items: { index: number; date: string }[] = [];
  const regex =
    /<ResponseTrafficIndexHistory>[\s\S]*?<TrafficIndex>(\d+)<\/TrafficIndex>[\s\S]*?<TrafficIndexDate>([^<]*)<\/TrafficIndexDate>[\s\S]*?<\/ResponseTrafficIndexHistory>/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(xml)) !== null) {
    items.push({ index: Number(m[1]), date: m[2] });
  }
  return items;
}

function numericIndex(value: unknown) {
  return typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
}

function parseCurrentIndex(xml: string): number {
  const result = Number(parseXmlValue(xml, 'Result') || NaN);
  if (Number.isFinite(result) && result >= 0) return result;

  const trafficIndex = Number(parseXmlValue(xml, 'TrafficIndex') || NaN);
  if (Number.isFinite(trafficIndex) && trafficIndex >= 0) return trafficIndex;

  return NaN;
}

function parseCurrentPayload(payload: string): number {
  try {
    const json = JSON.parse(payload) as { Result?: number; TrafficIndex?: number };
    const fromResult = numericIndex(json?.Result);
    if (Number.isFinite(fromResult) && fromResult >= 0) return fromResult;

    const fromTrafficIndex = numericIndex(json?.TrafficIndex);
    if (Number.isFinite(fromTrafficIndex) && fromTrafficIndex >= 0) return fromTrafficIndex;
  } catch {
    // Not JSON, continue with XML parser fallback.
  }

  return parseCurrentIndex(payload);
}

function parseHistoryPayload(payload: string): { index: number; date: string }[] {
  try {
    const json = JSON.parse(payload) as Array<{ TrafficIndex?: number; TrafficIndexDate?: string }>;
    if (Array.isArray(json)) {
      return json
        .map(item => ({
          index: numericIndex(item?.TrafficIndex),
          date: typeof item?.TrafficIndexDate === 'string' ? item.TrafficIndexDate : '',
        }))
        .filter(item => indexValid(item.index) && item.date);
    }
  } catch {
    // Not JSON, continue with XML parser fallback.
  }

  return parseArrayItems(payload);
}

function indexValid(index: number) {
  return Number.isFinite(index) && index >= 0 && index <= 100;
}

function timestamp(value: string) {
  // İBB's hourly values have no offset and use Istanbul local time.
  return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? value : value + '+03:00');
}

async function read(url: string, send: typeof fetch) {
  const response = await send(url, {
    headers: { Accept: 'application/xml, application/json' }, cache: 'no-store',
    redirect: 'error', signal: AbortSignal.timeout(4200),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('HTTP ' + response.status);
  }
  return response.text();
}

export async function readTraffic(send: typeof fetch = fetch, now = Date.now()) {
  const [current, hourly] = await Promise.allSettled([
    read(TRAFFIC_CURRENT_API, send).then(parseCurrentPayload),
    read(TRAFFIC_HISTORY_API, send).then(parseHistoryPayload),
  ]);
  return selectIndex(current.status === 'fulfilled' ? current.value : NaN, now, hourly.status === 'fulfilled' ? hourly.value : [], now);
}

function selectIndex(index: number, observed: number, rows: ReturnType<typeof parseHistoryPayload>, now: number) {
  const history = rows
    .filter(row => indexValid(row.index) && timestamp(row.date) <= now + 60_000 && timestamp(row.date) >= now - 25 * 3_600_000)
    .sort((a, b) => timestamp(b.date) - timestamp(a.date));
  if (indexValid(index) && now - observed <= 600_000 && observed <= now + 60_000) {
    return { index, date: new Date(observed).toISOString(), history, source: 'current' };
  }
  if (history[0] && now - timestamp(history[0].date) <= 90 * 60_000) {
    return { ...history[0], history, source: 'hourly' };
  }
  return null;
}

const trafficCache = 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/traffic-index';

export async function trafficSnapshot(send: typeof fetch = fetch, now = Date.now(),
  pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))) {
  // İBB is reachable from the CMS when direct requests from Frankfurt time out.
  // Retry only this public read. The route's CDN cache absorbs normal demand.
  // The host's page cache can keep a REST URL past its HTTP max-age.
  // All readers in one five-minute window share the same cache entry.
  const url = new URL(trafficCache);
  url.searchParams.set('window', String(Math.floor(now / 300_000)));
  const started = Date.now();
  let direct: ReturnType<typeof readTraffic> | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await send(url, {
        headers: { Accept: 'application/json' }, cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(attempt ? 3400 : 4900),
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status < 500 || attempt) break;
        const delay = gatewayRetryMs(response.headers.get('retry-after'));
        if (delay === null || Date.now() - started + delay > 9500) break;
        if (delay > 0) {
          // Try İBB while the host cools down. Do not delay a direct success.
          const retryAt = Date.now() + delay + 150;
          direct = readTraffic(send, now);
          const result = await direct;
          if (result) return result;
          await pause(Math.max(0, retryAt - Date.now()));
        }
        continue;
      }
      const data = await response.json();
      const result = selectIndex(numericIndex(data?.current), numericIndex(data?.at) * 1000,
        parseHistoryPayload(JSON.stringify(data?.history ?? [])), now);
      if (result) return { ...result, via: 'cms' };
      break;
    } catch {
      // An interrupted cache read is safe to repeat.
    }
  }
  return direct ?? readTraffic(send, now);
}
