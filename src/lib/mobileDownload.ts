export const mobileDownloadPath = '/mobil-indir';
const site = 'https://hizliulasim.com';
const androidPackage = 'com.hizliulasim.app';
const appleId = '6848226611';

export const appStores = {
  ios: { name: 'App Store', url: `https://apps.apple.com/tr/app/id${appleId}` },
  android: {
    name: 'Google Play',
    url: `https://play.google.com/store/apps/details?id=${androidPackage}&hl=tr&pli=1`,
  },
} as const;

export const mobileAgents = {
  android: /\bAndroid\b/i,
  ios: /\b(iPhone|iPod|iPad)\b/i,
  mac: /\bMacintosh\b/i,
  windowsPhone: /\bWindows Phone\b/i,
  app: /\bHizliUlasim(?:Android|iOS)?\/|;\s*wv\b/i,
  safari: /^(?!.*(?:CriOS|FxiOS|EdgiOS|OPiOS|GSA|DuckDuckGo)\/).*Version\/[\d.]+.*Safari\//i,
};

export function mobilePlatform({ userAgent, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>) {
  if (mobileAgents.windowsPhone.test(userAgent)) return null;
  if (mobileAgents.android.test(userAgent)) return 'android';
  // iPadOS can request the desktop site and identify itself as a Mac.
  if (mobileAgents.ios.test(userAgent) || (mobileAgents.mac.test(userAgent) && maxTouchPoints > 1)) {
    return 'ios';
  }
  return null;
}

type RelatedAppsNavigator = {
  getInstalledRelatedApps?: () => Promise<{ platform: string; id?: string }[]>;
};

export async function hasAndroidApp(browser: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & RelatedAppsNavigator) {
  if (mobilePlatform(browser) !== 'android' || mobileAgents.app.test(browser.userAgent)) return false;
  try {
    const apps = await browser.getInstalledRelatedApps?.();
    return !!apps?.some(app => app.platform === 'play' && app.id === androidPackage);
  } catch {
    // Private browsing and permissions policies can deny the check.
    return false;
  }
}

// Chrome requires a user click on the intent. Do not let the page override
// the destination host, package or fallback through a crafted fragment.
export function androidAppLink({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  const fragment = /^#[\w-]+$/.test(hash) ? hash : '';
  const url = new URL(site);
  url.pathname = pathname;
  url.search = search;
  return `intent://${url.host}${url.pathname}${url.search}${fragment}#Intent;scheme=https;package=${androidPackage};`
    + `S.browser_fallback_url=${encodeURIComponent(site + mobileDownloadPath)};end`;
}

// Keep this limited to public sections implemented in the native iOS router.
export const appleSections = [
  'otobus-hatlari', 'otobus-duraklari', 'minibus-hatlari', 'rayli-sistemler',
  'ulasim-durumu', 'ulasim-ucreti-hesaplama', 'ulasim-rehberi', 'saat-bilgileri',
  'yuruyus-rotalari', 'otopark-ucretleri', 'sarj-istasyonlari', 'kent-lokantalari',
  'nobetci-eczaneler', 'benzin-istasyonlari', 'tuvaletler', 'engelsiz-erisim', 'iletisim', 'kunye',
  'gizlilik-politikasi', 'cerez-politikasi', 'veri-kaynaklari', 'arama',
];

export function appleBannerContent(pathname: string) {
  const id = `app-id=${appleId}`;
  if (pathname !== '/' && !appleSections.includes(pathname.split('/')[1])) return id;
  const url = new URL(site);
  url.pathname = pathname;
  return `${id}, app-argument=${url.href.replaceAll(',', '%2C')}`;
}
