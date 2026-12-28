import { sendCmsRequest } from '../../../../services/cms-connection.ts';
import { cmsPost } from '../../../../services/cms-post.ts';
import type { checkBotId } from 'botid/server';
import { getAnonymousAnalyticsSecret } from '../../../../lib/anonymousAnalyticsSecret.ts';
import { defaultAnalyticsApi, getAnalyticsUpstream } from '../upstream.ts';
import { countryLogOnly, trafficCheckEnabled } from './config.ts';
import { analyticsCrawler } from './crawler.ts';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const UUID_BYTES = 36;
type Verdict = 'suspicious' | 'verified' | 'clear' | 'unavailable';

interface TrafficCheckDependencies {
  checkBotId: typeof checkBotId;
  secret?: string;
  wpApi?: string;
  siteUrl?: string;
  vercelProduction?: boolean;
  verificationTimeoutMs?: number;
  fetchImpl?: typeof sendCmsRequest;
}

function emptyResponse(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

// Keep the UUID in the request body, outside the headers processed by BotID.
async function readTab(request: Request): Promise<string | null> {
  const length = request.headers.get('content-length');
  if (!request.body || request.body.locked || (length !== null && length !== String(UUID_BYTES))
    || !/^text\/plain(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get('content-type') ?? '')) return null;
  const reader = request.body.getReader();
  const timeout = AbortSignal.timeout(2_000);
  const cancel = () => { void reader.cancel().catch(() => {}); };
  timeout.addEventListener('abort', cancel, { once: true });
  let tab = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return !timeout.aborted && UUID_V4.test(tab) ? tab : null;
      if (tab.length + value.byteLength > UUID_BYTES) {
        cancel();
        return null;
      }
      tab += String.fromCharCode(...value);
    }
  } catch {
    return null;
  } finally {
    timeout.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

async function verifyBasic(check: typeof checkBotId, timeoutMs: number): Promise<Verdict> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      check({ advancedOptions: { checkLevel: 'basic' } }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    if (!result || result.bypassed !== false) return 'unavailable';
    if (result.isVerifiedBot === true) return 'verified';
    if (result.isVerifiedBot !== false) return 'unavailable';
    if (result.isBot === true && result.isHuman === false) return 'suspicious';
    if (result.isBot === false && result.isHuman === true) return 'clear';
    return 'unavailable';
  } catch {
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}

export function createTrafficCheckPost({
  checkBotId,
  secret = getAnonymousAnalyticsSecret(),
  wpApi = defaultAnalyticsApi,
  siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://hizliulasim.com',
  vercelProduction = trafficCheckEnabled(),
  verificationTimeoutMs = 2_000,
  fetchImpl = sendCmsRequest,
}: TrafficCheckDependencies) {
  const upstream = getAnalyticsUpstream(wpApi, 'traffic-check');
  const siteOrigin = URL.canParse(siteUrl) ? new URL(siteUrl).origin : undefined;

  return async function postTrafficCheck(request: Request) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    if (!origin || (origin !== url.origin && origin !== siteOrigin)
      || (fetchSite && fetchSite !== 'same-origin')) return emptyResponse(403);
    if (request.method !== 'POST' || url.search || request.headers.has('content-encoding')) return emptyResponse(400);
    if (!vercelProduction || !upstream || !secret || countryLogOnly(request.headers, vercelProduction)
      || analyticsCrawler(request.headers, vercelProduction)) {
      return emptyResponse(204);
    }
    const tab = await readTab(request);
    if (!tab) return emptyResponse(400);

    // Only the server's SDK result is authoritative. A missing challenge is inconclusive.
    const verdict = request.headers.get('x-is-human')?.trim()
      ? await verifyBasic(checkBotId, verificationTimeoutMs) : 'unavailable';
    try {
      await cmsPost(upstream, {
        method: 'POST',
        headers: {
          'X-Hizliulasim-Analytics-Key': secret,
          'X-Hizliulasim-Analytics-Tab': tab,
          'X-Hizliulasim-Analytics-Verdict': verdict,
        },
        signal: AbortSignal.timeout(9_000),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      }, 'analytics', fetchImpl);
    } catch {
      // An observation must never retry the page view or affect access to the site.
    }
    // Secondary metrics don't carry the page counter's ID. Tell the current
    // document to drop them before aggregation without exposing a bot category.
    const response = emptyResponse(204);
    if (verdict === 'suspicious' || verdict === 'verified') {
      response.headers.set('X-Hizliulasim-Analytics-Events', 'omit');
    }
    return response;
  };
}
