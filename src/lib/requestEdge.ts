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
