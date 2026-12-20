// Only the edge's own country header is authoritative. This is an analytics
// scope, never a page access rule or a bot verdict.
export function countryLogOnly(headers: Headers, vercel: boolean): boolean {
  return vercel && headers.get('x-vercel-ip-country') === 'HK';
}

export function trafficCheckEnabled(): boolean {
  return process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production'
    && process.env.NODE_ENV === 'production';
}
