import { appStores, mobileDownloadPath, mobilePlatform } from '../../lib/mobileDownload.ts';

// The map picker is exclusive to the app. Web starts on Google and
// follows the existing flat map fallback if Google cannot load.
export const plannerMaps = [
  { label: 'Google Maps', google: true },
  { label: 'Hızlı Ulaşım 3B', google: false },
] as const;

// A generic Android "wv" token can also mean a link opened inside a social app.
export function isPlannerApp(userAgent: string) {
  return /\bHizliUlasim(?:Android|iOS)?\/\d/i.test(userAgent);
}

export function mapDownload(browser: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>) {
  if (isPlannerApp(browser.userAgent)) return null;
  const platform = mobilePlatform(browser);
  // The native iOS planner doesn't embed this map yet.
  if (platform === 'ios') return null;
  return platform === 'android'
    ? { href: mobileDownloadPath, label: '3B harita için uygulamayı indir' }
    : { href: appStores.android.url, label: '3B harita için Android uygulamasını indir' };
}

// This is a coarse browser hint, not a hardware inventory. Never persist it.
type MapDevice = {
  readonly deviceMemory?: number;
  readonly userAgent?: string;
  readonly userAgentData?: { readonly mobile?: boolean };
};

function phoneMemory(device?: MapDevice): number | undefined {
  const gb = device?.deviceMemory;
  // A 6 GB Android WebView can report 4 GB.
  if (typeof gb !== 'number' || !Number.isFinite(gb) || gb <= 0) return;
  if (device?.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(device?.userAgent ?? '')) return gb;
}

// Whether to release an inactive engine is independent of rendering detail.
export function isLowMemoryPhone(device?: MapDevice): boolean {
  return (phoneMemory(device) ?? Infinity) <= 2;
}

export function stageLineDetails(device?: MapDevice): boolean {
  return (phoneMemory(device) ?? Infinity) <= 4;
}

// WebKit can discard an idle WebGL surface before the full overview is ready.
// Include iOS browsers with their own product tokens, but avoid allocating a
// retained buffer for Chromium and Android WebView.
export function retainLineFrame(ua: string): boolean {
  return /AppleWebKit\//i.test(ua) && !/(?:Chrome|Chromium|Android)\b/i.test(ua);
}
