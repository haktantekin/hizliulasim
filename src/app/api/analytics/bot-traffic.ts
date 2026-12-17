import { classifyAnalyticsBot } from '../../../lib/analyticsBot.ts';
import { getAnonymousAnalyticsSecret } from '../../../lib/anonymousAnalyticsSecret.ts';
import { getAnalyticsPublicPath } from './page-view/path.ts';
import { defaultAnalyticsApi, getAnalyticsUpstream } from './upstream.ts';

export function createBotReporter({
  secret = getAnonymousAnalyticsSecret(),
  wpApi = defaultAnalyticsApi,
  fetchImpl = fetch,
} = {}) {
  const endpoint = getAnalyticsUpstream(wpApi, 'bot');
  return function reportBotRequest(request: Request, pathname: string): Promise<void> | null {
    if (!endpoint || !secret || request.method !== 'GET') return null;
    const { headers } = request;
    const bot = classifyAnalyticsBot(headers.get('user-agent'));
    if (!bot) return null;
    const path = getAnalyticsPublicPath(pathname);
    const destination = headers.get('sec-fetch-dest');
    const accept = headers.get('accept');
    if (!path || (destination && destination !== 'document')
      || (accept && !/(?:text\/html|application\/xhtml\+xml|\*\/\*)/i.test(accept))
      || headers.has('rsc') || headers.has('next-router-state-tree')
      || headers.has('next-router-prefetch') || headers.has('next-router-segment-prefetch')
      || /prefetch/i.test(headers.get('purpose') ?? '') || /prefetch/i.test(headers.get('sec-purpose') ?? '')
      || new URL(request.url).searchParams.has('_rsc')) return null;

    // Never relay visitor headers, identifiers, query parameters or the raw user agent.
    return fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'X-Hizliulasim-Analytics-Key': secret,
        'X-Hizliulasim-Analytics-Bot': bot,
        'X-Hizliulasim-Analytics-Path': path,
      },
      signal: AbortSignal.timeout(4_000),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    }).then(() => {}, () => {
      // Best effort only. A reporting failure cannot affect the page or create a visitor.
    });
  };
}
