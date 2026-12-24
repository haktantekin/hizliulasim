import { BROKEN_HAT_SLUGS } from '../broken-redirects.ts';
import { getContentRedirect } from './contentRedirects.ts';

const brokenLines = new Set(Array.from(BROKEN_HAT_SLUGS, (code) => code.toLowerCase()));

function busLineRedirect(path: string): string | undefined {
  const slug = /^\/otobus-hatlari\/([^/]+)$/.exec(path)?.[1];
  if (!slug) return;

  // Compare letters, not the casing of UTF-8 escapes (%C3%BC and %c3%bc are both ü).
  let code: string;
  try {
    code = decodeURIComponent(slug);
  } catch {
    return;
  }
  const lower = code.normalize('NFC').replace(/İ/g, 'i').toLowerCase();
  if (brokenLines.has(lower)) return '/otobus-hatlari';
  if (code === lower || !/^[a-z0-9çğıöşü-]+$/.test(lower)) return;
  return '/otobus-hatlari/' + encodeURIComponent(lower);
}

type CanonicalRequestUrlInput = {
  requestUrl: string;
  forwardedProtocol: string | null;
  host: string;
};

export function getCanonicalRequestUrl({
  requestUrl,
  forwardedProtocol,
  host,
}: CanonicalRequestUrlInput): URL | null {
  const url = new URL(requestUrl);
  const isLocalhost = host.includes('localhost') || host.includes('127.0.0.1');
  const needsApexDomain = host.startsWith('www.') && !isLocalhost;
  const effectiveProtocol = forwardedProtocol?.split(',')[0]?.trim() || url.protocol.replace(':', '');
  const needsHttps = effectiveProtocol === 'http' && !isLocalhost;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const destination = getContentRedirect(path) ?? busLineRedirect(path) ?? path;

  if (!needsApexDomain && !needsHttps && url.pathname === destination) return null;

  if (needsApexDomain) {
    url.hostname = 'hizliulasim.com';
    url.port = '';
  }
  if (needsHttps) url.protocol = 'https:';
  url.pathname = destination;

  return url;
}
