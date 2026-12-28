import { cmsPost } from '../../../services/cms-post.ts';
import { isAgentPage } from '../../../lib/agentPaths.ts';
import { getAnonymousAnalyticsSecret } from '../../../lib/anonymousAnalyticsSecret.ts';
import { getAnalyticsPublicPath } from './page-view/path.ts';
import { analyticsCrawler } from './traffic-check/crawler.ts';
import { defaultAnalyticsApi, getAnalyticsUpstream } from './upstream.ts';

// Keep a single compatible write while the CMS and the web deployment roll out independently.
const previousGroups: Record<string, string> = {
  gptbot: 'openai', chatgpt_user: 'openai', oai_search: 'openai',
  claude_search: 'ai', claude_user: 'ai', claude_agent: 'ai', claudebot: 'ai', claude_legacy: 'ai',
  perplexitybot: 'ai', perplexity_user: 'ai', google_agent: 'google', gemini_notebook: 'google',
};

export function createBotReporter({
  secret = getAnonymousAnalyticsSecret(),
  wpApi = defaultAnalyticsApi,
  vercelRuntime = process.env.VERCEL === '1',
  fetchImpl = fetch,
} = {}) {
  const endpoint = getAnalyticsUpstream(wpApi, 'bot');
  return function reportBotRequest(request: Request, pathname: string): Promise<void> | null {
    if (!endpoint || !secret || request.method !== 'GET') return null;
    const { headers } = request;
    const bot = analyticsCrawler(headers, vercelRuntime);
    if (!bot) return null;
    const markdown = pathname.endsWith('.md') && isAgentPage(pathname.slice(0, -3));
    const path = markdown || pathname === '/llms.txt' ? pathname : getAnalyticsPublicPath(pathname);
    const destination = headers.get('sec-fetch-dest');
    const accept = headers.get('accept');
    if (!path || (destination && destination !== 'document')
      || (accept && !markdown && pathname !== '/llms.txt' && !/(?:text\/html|application\/xhtml\+xml|\*\/\*)/i.test(accept))
      || headers.has('rsc') || headers.has('next-router-state-tree')
      || headers.has('next-router-prefetch') || headers.has('next-router-segment-prefetch')
      || /prefetch/i.test(headers.get('purpose') ?? '') || /prefetch/i.test(headers.get('sec-purpose') ?? '')
      || new URL(request.url).searchParams.has('_rsc')) return null;

    // Never relay visitor headers, identifiers, query parameters or the raw user agent.
    return cmsPost(endpoint, {
      method: 'POST',
      headers: {
        'X-Hizliulasim-Analytics-Key': secret,
        'X-Hizliulasim-Analytics-Bot': previousGroups[bot] ?? bot,
          ...(previousGroups[bot] && { 'X-Hizliulasim-Analytics-Agent': bot }),
        'X-Hizliulasim-Analytics-Path': path,
      },
      signal: AbortSignal.timeout(4_000),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    }, 'analytics', fetchImpl).then(() => {}, () => {
      // Best effort only. A reporting failure cannot affect the page or create a visitor.
    });
  };
}
