// Only the edge's own country header is authoritative. This is an analytics
// scope, never a page access rule or a bot verdict.
export function countryLogOnly(headers: Headers, vercel: boolean): boolean {
  if (!vercel) return false;
  const country = headers.get('x-vercel-ip-country');
  return country === 'HK' || country === 'SG' || country === 'US';
}

export function trafficCheckEnabled(): boolean {
  return process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production'
    && process.env.NODE_ENV === 'production';
}
