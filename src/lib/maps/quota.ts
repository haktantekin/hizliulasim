import { createHmac } from 'node:crypto';

export type QuotaKind = 'maps' | 'routes';

export function mapLimit(value?: string) {
  return value === undefined ? 9000 : /^\d+$/.test(value) ? Math.min(9000, Number(value)) : 0;
}

const developmentCounts = { maps: 0, routes: 0 };

export async function reserveGoogle(kind: QuotaKind, fetcher = fetch) {
  const limit = mapLimit(kind === 'maps' ? process.env.GOOGLE_MAP_MONTHLY_LIMIT : process.env.GOOGLE_ROUTE_MONTHLY_LIMIT);
  if (!limit) return false;
  // Never send test reservations to the production counter during local next dev.
  if (process.env.NODE_ENV === 'development' && !process.env.VERCEL) {
    return ++developmentCounts[kind] <= Math.min(limit, 12);
  }
  const secret = (process.env.MAP_QUOTA_SECRET || process.env.GOOGLE_AUTH_BRIDGE_SECRET)?.trim();
  if (!secret || secret.length < 32) return false;
  const api = (process.env.NEXT_PUBLIC_WP_API_URL || 'https://cms.hizliulasim.com/wp-json/wp/v2').replace(/\/wp\/v2\/?$/, '');
  if (!api.startsWith('https://')) return false;
  const body = JSON.stringify({ time: Math.floor(Date.now() / 1000), kind, limit });
  const key = createHmac('sha256', secret).update('hizliulasim/map-quota/v1').digest();
  const signature = createHmac('sha256', key).update(body).digest('hex');
  try {
    const response = await fetcher(api + '/hizliulasim/v1/maps/reserve', {
      method: 'POST', cache: 'no-store', redirect: 'error', body, signal: AbortSignal.timeout(2400),
      headers: { 'Content-Type': 'application/json', 'X-HU-Maps': signature },
    });
    return response.ok && (await response.json())?.allowed === true;
  } catch { return false; }
}

export function sameSiteMapRequest(request: Request) {
  const origin = request.headers.get('origin');
  const url = new URL(request.url);
  const host = request.headers.get('host') || url.host;
  const protocol = process.env.NODE_ENV === 'production' ? 'https:' : url.protocol;
  return (!origin || origin === protocol + '//' + host)
    && !['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '')
    && request.headers.get('content-type')?.split(';')[0] === 'application/json';
}
