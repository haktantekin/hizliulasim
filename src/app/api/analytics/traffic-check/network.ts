import { createHmac } from 'node:crypto';
import ranges from './networks.json' with { type: 'json' };
import { addressKey, inRanges } from './ip.mjs';

// Only call behind Vercel. No forwarded chains, client-supplied classifications,
// geography, raw IPs, browser fingerprints or external lookups.
export function analyticsNetwork(headers: Headers, secret: string, now = Date.now()): string {
  const key = addressKey(headers.get('x-vercel-forwarded-for') ?? '');
  if (!key || !inRanges(key, ranges)) return 'ordinary';
  const tag = createHmac('sha256', secret)
    .update('analytics/hosting/v1/' + Math.floor(now / 3_600_000) + '/' + key)
    .digest('hex').slice(0, 32);
  return 'hosting-' + tag;
}
