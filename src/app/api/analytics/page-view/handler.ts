import { sendCmsRequest } from '../../../../services/cms-connection.ts';
import { cmsPost } from '../../../../services/cms-post.ts';
import { edgeCountry, edgeTurkishProvince, trustedEdge } from '../../../../lib/requestEdge.ts';
import { getAnonymousAnalyticsSecret } from '../../../../lib/anonymousAnalyticsSecret.ts';
import { defaultAnalyticsApi, getAnalyticsUpstream } from '../upstream.ts';
import { countryLogOnly, trafficCheckEnabled } from '../traffic-check/config.ts';
import { analyticsCrawler } from '../traffic-check/crawler.ts';
import { analyticsNetwork } from '../traffic-check/network.ts';
import { analyticsPlatform } from './platform.ts';
import { getAnalyticsPublicPath } from './path.ts';
import { analyticsSourceHeader, isAnalyticsSource } from './source.ts';
import { readActivity, type AnalyticsBodyEvent } from '../activity/payload.ts';

const TAB_HEADER = 'X-Hizliulasim-Analytics-Tab';
const PATH_HEADER = 'X-Hizliulasim-Analytics-Path';
const SEQUENCE_HEADER = 'X-Hizliulasim-Analytics-Sequence';
const COUNTRY_HEADER = 'X-Hizliulasim-Analytics-Country';
const EVENTS_HEADER = 'X-Hizliulasim-Analytics-Events';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const PAGE_SEQUENCE = /^[1-9][0-9]{0,8}$/u;

type AnalyticsEvent = 'page-view' | 'presence' | 'assistant' | AnalyticsBodyEvent;

interface AnalyticsDependencies {
  secret?: string;
  wpApi?: string;
  siteUrl?: string;
  vercelRuntime?: boolean;
  observeTraffic?: boolean;
  fetchImpl?: typeof sendCmsRequest;
}

function emptyResponse(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function createAnalyticsPost(event: AnalyticsEvent, {
  secret = getAnonymousAnalyticsSecret(),
  wpApi = defaultAnalyticsApi,
  siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://hizliulasim.com',
  vercelRuntime = trustedEdge(),
  observeTraffic = trafficCheckEnabled(),
  fetchImpl = sendCmsRequest,
}: AnalyticsDependencies = {}) {
  const upstream = getAnalyticsUpstream(wpApi, event);
  const siteOrigin = URL.canParse(siteUrl) ? new URL(siteUrl).origin : undefined;

  return async function postAnalyticsEvent(request: Request) {
    const requestUrl = new URL(request.url);
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    if (!origin || (origin !== requestUrl.origin && origin !== siteOrigin)
      || (fetchSite && fetchSite !== 'same-origin')) {
      return emptyResponse(403);
    }

    // Proxy records the original document request, including for non-JS crawlers.
    // A crawler running our client must never start a session or contribute events.
    const logOnly = countryLogOnly(request.headers, vercelRuntime);
    if (analyticsCrawler(request.headers, vercelRuntime)
      || (logOnly && (event !== 'page-view' || !request.headers.has(TAB_HEADER)))) {
      const response = emptyResponse(204);
      response.headers.set(EVENTS_HEADER, 'omit');
      return response;
    }

    if (event !== 'page-view' && event !== 'presence' && event !== 'assistant') {
      if (requestUrl.search || request.headers.has('content-encoding')) return emptyResponse(400);
      if (!upstream || !secret) return emptyResponse(503);
      const activity = await readActivity(request, event);
      if (!activity) return emptyResponse(400);
      try {
        const result = await cmsPost(upstream, {
          method: 'POST',
          headers: { 'X-Hizliulasim-Analytics-Key': secret, 'Content-Type': 'application/json' },
          body: JSON.stringify(activity),
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          // Allow one gateway cooldown within the ten-second batch interval.
          signal: AbortSignal.timeout(9_000),
        }, 'analytics', fetchImpl);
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
    if (tabId === null ? event !== 'page-view' : !UUID_V4.test(tabId)) {
      return emptyResponse(400);
    }

    if (!upstream || !secret) return emptyResponse(503);

    const headers: Record<string, string> = { 'X-Hizliulasim-Analytics-Key': secret };
    if (tabId !== null) headers[TAB_HEADER] = tabId;
    const anonymous = logOnly || event === 'assistant';
    const path = anonymous ? null : getAnalyticsPublicPath(request.headers.get(PATH_HEADER));
    if (path !== null) headers[PATH_HEADER] = path;
    const sequence = anonymous ? null : request.headers.get(SEQUENCE_HEADER);
    if (tabId !== null && sequence !== null && PAGE_SEQUENCE.test(sequence)) headers[SEQUENCE_HEADER] = sequence;
    const source = anonymous ? null : request.headers.get(analyticsSourceHeader);
    if (tabId !== null && isAnalyticsSource(source)) {
      if (source === 'claude' || source === 'gemini' || source === 'perplexity') {
        headers[analyticsSourceHeader] = source === 'gemini' ? 'google' : 'other';
        headers['X-Hizliulasim-Analytics-AI-Source'] = source;
      } else {
        headers[analyticsSourceHeader] = source;
      }
    }
    if (!logOnly && event === 'page-view' && tabId !== null) {
      const platform = analyticsPlatform(request.headers);
      if (platform) headers['X-Hizliulasim-Analytics-Platform'] = platform;
    }
    if (event === 'page-view' && tabId !== null && vercelRuntime) {
      const country = edgeCountry(request.headers);
      if (country !== null && /^[A-Z]{2}$/u.test(country)) headers[COUNTRY_HEADER] = country;
      const province = edgeTurkishProvince(request.headers, requestUrl.pathname);
      if (province) headers['X-Hizliulasim-Analytics-Province'] = province;
      if (path) headers['X-Hizliulasim-Analytics-Network'] = analyticsNetwork(request.headers, secret);
    }
    try {
      const result = await cmsPost(upstream, {
        method: 'POST',
        headers,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(9_000),
      }, 'analytics', fetchImpl);
      if (result.status !== 204) return emptyResponse(502);
      const response = emptyResponse(204);
      if (logOnly || result.headers.get(EVENTS_HEADER) === 'omit') {
        response.headers.set(EVENTS_HEADER, 'omit');
      } else if (observeTraffic && event === 'page-view' && tabId && path) {
        // Only ask for a check once the ordinary visitor record already exists.
        response.headers.set('X-Hizliulasim-Analytics-Check', 'basic');
      }
      return response;
    } catch {
      return emptyResponse(502);
    }
  };
}

export function createPageViewPost(dependencies?: AnalyticsDependencies) {
  return createAnalyticsPost('page-view', dependencies);
}
