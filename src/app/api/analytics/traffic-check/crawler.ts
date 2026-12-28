import { classifyAnalyticsBot, type AnalyticsBot } from '../../../../lib/analyticsBot.ts';
import googleCrawlers from './google-crawlers.json' with { type: 'json' };
import { addressKey, inRanges } from './ip.mjs';
import { edgeAddress } from '../../../../lib/requestEdge.ts';

// One reporting decision for the original document and every analytics POST.
// A crawler range identifies Google, but cannot tell which Google product ran.
export function analyticsCrawler(headers: Headers, vercelRuntime: boolean): AnalyticsBot | null {
  const declared = classifyAnalyticsBot(headers.get('user-agent'));
  if (!vercelRuntime || (declared && declared !== 'other')) return declared;
  const key = addressKey(edgeAddress(headers));
  return key && inRanges(key, googleCrawlers) ? 'google' : declared;
}
