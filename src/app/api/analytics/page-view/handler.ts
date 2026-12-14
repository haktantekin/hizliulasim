import { getAnonymousAnalyticsSecret } from '../../../../lib/anonymousAnalyticsSecret.ts';
import { getAnalyticsPublicPath } from './path.ts';
import { analyticsSourceHeader, isAnalyticsSource } from './source.ts';
import { readActivity, type AnalyticsBodyEvent } from '../activity/payload.ts';

const API_PATH = '/hizliulasim/v1/analytics';
const DEFAULT_WORDPRESS_API = 'https://cms.hizliulasim.com/wp-json';
const TAB_HEADER = 'X-Hizliulasim-Analytics-Tab';
const PATH_HEADER = 'X-Hizliulasim-Analytics-Path';
const SEQUENCE_HEADER = 'X-Hizliulasim-Analytics-Sequence';
const COUNTRY_HEADER = 'X-Hizliulasim-Analytics-Country';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const PAGE_SEQUENCE = /^[1-9][0-9]{0,8}$/u;

type AnalyticsEvent = 'page-view' | 'presence' | AnalyticsBodyEvent;

interface AnalyticsDependencies {
  secret?: string;
  wpApi?: string;
  siteUrl?: string;
  vercelRuntime?: boolean;
  fetchImpl?: typeof fetch;
}

function getUpstreamUrl(wpApi: string, event: AnalyticsEvent): URL | null {
  if (!URL.canParse(wpApi)) return null;

  const upstream = new URL(wpApi);
  const apiRoot = upstream.pathname.replace(/\/wp\/v2\/?$/u, '').replace(/\/$/u, '');
  if (upstream.protocol !== 'https:' || upstream.username || upstream.password || upstream.search || upstream.hash
    || !apiRoot.endsWith('/wp-json')) {
    return null;
  }

  upstream.pathname = `${apiRoot}${API_PATH}/${event}`;
  return upstream;
}

function emptyResponse(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function createAnalyticsPost(event: AnalyticsEvent, {
  secret = getAnonymousAnalyticsSecret(),
  wpApi = process.env.NEXT_PUBLIC_WP_API_URL?.trim() ?? DEFAULT_WORDPRESS_API,
  siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://hizliulasim.com',
  vercelRuntime = process.env.VERCEL === '1',
  fetchImpl = fetch,
}: AnalyticsDependencies = {}) {
  const upstream = getUpstreamUrl(wpApi, event);
  const siteOrigin = URL.canParse(siteUrl) ? new URL(siteUrl).origin : undefined;

  return async function postAnalyticsEvent(request: Request) {
    const requestUrl = new URL(request.url);
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    if (!origin || (origin !== requestUrl.origin && origin !== siteOrigin)
      || (fetchSite && fetchSite !== 'same-origin')) {
      return emptyResponse(403);
    }

    if (event !== 'page-view' && event !== 'presence') {
      if (requestUrl.search || request.headers.has('content-encoding')) return emptyResponse(400);
      if (!upstream || !secret) return emptyResponse(503);
      const activity = await readActivity(request, event);
      if (!activity) return emptyResponse(400);
      try {
        const result = await fetchImpl(upstream, {
          method: 'POST',
          headers: { 'X-Hizliulasim-Analytics-Key': secret, 'Content-Type': 'application/json' },
          body: JSON.stringify(activity),
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          // Leave a second for transport before the client deadline and the next 10s batch.
          signal: AbortSignal.timeout(8_000),
        });
        return emptyResponse(result.status === 204 ? 204 : 502);
      } catch {
        return emptyResponse(502);
      }
    }

    const bodyLength = request.headers.get('content-length');
    if (requestUrl.search || (bodyLength !== null && bodyLength !== '0')
      || request.headers.has('transfer-encoding') || request.headers.has('content-type')) {
      return emptyResponse(400);
    }

    const tabId = request.headers.get(TAB_HEADER);
    if (tabId === null ? event === 'presence' : !UUID_V4.test(tabId)) {
      return emptyResponse(400);
    }

    if (!upstream || !secret) return emptyResponse(503);

    const headers: Record<string, string> = { 'X-Hizliulasim-Analytics-Key': secret };
    if (tabId !== null) headers[TAB_HEADER] = tabId;
    const path = getAnalyticsPublicPath(request.headers.get(PATH_HEADER));
    if (path !== null) headers[PATH_HEADER] = path;
    const sequence = request.headers.get(SEQUENCE_HEADER);
    if (tabId !== null && sequence !== null && PAGE_SEQUENCE.test(sequence)) headers[SEQUENCE_HEADER] = sequence;
    const source = request.headers.get(analyticsSourceHeader);
    if (tabId !== null && isAnalyticsSource(source)) headers[analyticsSourceHeader] = source;
    if (event === 'page-view' && tabId !== null && vercelRuntime) {
      const country = request.headers.get('x-vercel-ip-country');
      if (country !== null && /^[A-Z]{2}$/u.test(country)) headers[COUNTRY_HEADER] = country;
    }
    try {
      const result = await fetchImpl(upstream, {
        method: 'POST',
        headers,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(5_000),
      });
      return emptyResponse(result.status === 204 ? 204 : 502);
    } catch {
      return emptyResponse(502);
    }
  };
}

export function createPageViewPost(dependencies?: AnalyticsDependencies) {
  return createAnalyticsPost('page-view', dependencies);
}
