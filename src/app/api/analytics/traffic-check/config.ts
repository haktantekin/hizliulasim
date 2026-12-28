import { edgeCountry } from '../../../../lib/requestEdge.ts';

// Only the edge's own country header is authoritative. This is an analytics
// scope, never a page access rule or a bot verdict.
export function countryLogOnly(headers: Headers, trusted: boolean): boolean {
  if (!trusted) return false;
  const country = edgeCountry(headers);
  return country === 'HK' || country === 'SG' || country === 'US';
}

export function trafficCheckEnabled(): boolean {
  return process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production'
    && process.env.NODE_ENV === 'production';
}
