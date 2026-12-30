import { isIP } from 'node:net';

// Only enable on the private loopback service reached via our own tunnel.
// Never infer trust from a browser-supplied header or X-Forwarded-For.
export function cloudflareOrigin(): boolean {
  return process.env.VERCEL !== '1' && process.env.HU_EDGE_PROVIDER === 'cloudflare-tunnel';
}

export function trustedEdge(): boolean {
  return process.env.VERCEL === '1' || cloudflareOrigin();
}

export function edgeAddress(headers: Headers): string {
  const address = headers.get(cloudflareOrigin() ? 'cf-connecting-ip' : 'x-vercel-forwarded-for');
  return address && !address.includes('%') && isIP(address) ? address : '';
}

export function edgeCountry(headers: Headers): string | null {
  return headers.get(cloudflareOrigin() ? 'cf-ipcountry' : 'x-vercel-ip-country');
}

// The tunnel's request transform overwrites X-HU-TR-Province on these two paths.
// Never accept a city name, coordinates or a caller's CMS analytics header.
export function edgeTurkishProvince(headers: Headers, pathname: string): string | null {
  if (!trustedEdge() || edgeCountry(headers) !== 'TR'
    || !/^\/api\/analytics\/page-view\/?$/u.test(pathname)) return null;
  const region = headers.get(cloudflareOrigin() ? 'x-hu-tr-province' : 'x-vercel-ip-country-region');
  const code = region?.match(/^(?:TR-)?(0?[1-9]|[1-7][0-9]|8[01])$/u)?.[1];
  return code?.padStart(2, '0') ?? null;
}
