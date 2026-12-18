export const mobileDownloadPath = '/mobil-indir';

export const appStores = {
  ios: { name: 'App Store', url: 'https://apps.apple.com/tr/app/id6848226611' },
  android: {
    name: 'Google Play',
    url: 'https://play.google.com/store/apps/details?id=com.hizliulasim.app&hl=tr&pli=1',
  },
} as const;

export const mobileAgents = {
  android: /\bAndroid\b/i,
  ios: /\b(iPhone|iPod|iPad)\b/i,
  mac: /\bMacintosh\b/i,
  windowsPhone: /\bWindows Phone\b/i,
  app: /\bHizliUlasim(?:Android|iOS)?\/|;\s*wv\b/i,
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
