import { createHmac } from 'node:crypto';
import ranges from './networks.json' with { type: 'json' };
import { addressKey } from './ip.mjs';

function hosted(key: string) {
  const list = key.length === 8 ? ranges.ipv4 : ranges.ipv6;
  let low = 0;
  let high = list.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const range = list[mid];
    if (key < range.slice(0, key.length)) high = mid - 1;
    else if (key > range.slice(key.length)) low = mid + 1;
    else return true;
  }
  return false;
}

// Only call behind Vercel. No forwarded chains, client-supplied classifications,
// geography, raw IPs, browser fingerprints or external lookups.
export function analyticsNetwork(headers: Headers, secret: string, now = Date.now()): string {
  const key = addressKey(headers.get('x-vercel-forwarded-for') ?? '');
  if (!key || !hosted(key)) return 'ordinary';
  const tag = createHmac('sha256', secret)
    .update('analytics/hosting/v1/' + Math.floor(now / 3_600_000) + '/' + key)
    .digest('hex').slice(0, 32);
  return 'hosting-' + tag;
}
