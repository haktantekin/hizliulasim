import { getAnonymousAnalyticsSecret } from '../../../../lib/anonymousAnalyticsSecret.ts';

const API_PATH = '/hizliulasim/v1/analytics/page-view';
const DEFAULT_WORDPRESS_API = 'https://cms.hizliulasim.com/wp-json';

interface PageViewDependencies {
  secret?: string;
  wpApi?: string;
  siteUrl?: string;
  fetchImpl?: typeof fetch;
}

function getUpstreamUrl(wpApi: string): URL | null {
  if (!URL.canParse(wpApi)) return null;

  const upstream = new URL(wpApi);
  const apiRoot = upstream.pathname.replace(/\/wp\/v2\/?$/u, '').replace(/\/$/u, '');
  if (upstream.protocol !== 'https:' || upstream.username || upstream.password || upstream.search || upstream.hash
    || !apiRoot.endsWith('/wp-json')) {
    return null;
  }

  upstream.pathname = `${apiRoot}${API_PATH}`;
  return upstream;
}

function emptyResponse(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function createPageViewPost({
  secret = getAnonymousAnalyticsSecret(),
  wpApi = process.env.NEXT_PUBLIC_WP_API_URL?.trim() ?? DEFAULT_WORDPRESS_API,
  siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://hizliulasim.com',
  fetchImpl = fetch,
}: PageViewDependencies = {}) {
  const upstream = getUpstreamUrl(wpApi);
  const siteOrigin = URL.canParse(siteUrl) ? new URL(siteUrl).origin : undefined;

  return async function postPageView(request: Request) {
    const requestUrl = new URL(request.url);
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    if (!origin || (origin !== requestUrl.origin && origin !== siteOrigin)
      || (fetchSite && fetchSite !== 'same-origin')) {
      return emptyResponse(403);
    }

    const bodyLength = request.headers.get('content-length');
    if (requestUrl.search || (bodyLength !== null && bodyLength !== '0')
      || request.headers.has('transfer-encoding') || request.headers.has('content-type')) {
      return emptyResponse(400);
    }

    if (!upstream || !secret) return emptyResponse(503);

    try {
      const result = await fetchImpl(upstream, {
        method: 'POST',
        headers: { 'X-Hizliulasim-Analytics-Key': secret },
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
