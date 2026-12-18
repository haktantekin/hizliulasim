/** Derive a coarse category only. Never forward user agents, package names or client hints. */
export function analyticsPlatform(headers: Headers) {
  const ua = headers.get('user-agent') ?? '';
  if (headers.get('x-hizliulasim-native') === 'ios' && !headers.has('sec-fetch-site')
    && !/Mozilla\//i.test(ua)) return 'ios';
  if (/\bAndroid\b/i.test(ua)) {
    if (/(?:^|\s)HizliUlasimAndroid\/1(?:\s|$)/u.test(ua)
      || headers.get('x-requested-with') === 'com.hizliulasim.app') return 'android';
    // A generic WebView may also be a link opened in another app.
    if (/;\s*wv\b/i.test(ua)) return 'unknown';
    return 'mobile';
  }
  if (headers.get('sec-ch-ua-mobile') === '?1' || /\b(?:iPhone|iPod|iPad|Mobile|Tablet|Windows Phone)\b/i.test(ua)) {
    return 'mobile';
  }
  if (headers.get('sec-ch-ua-mobile') === '?0' || /\b(?:Windows NT|Macintosh|X11|CrOS|Linux)\b/i.test(ua)) {
    return 'web';
  }
  return ua ? 'unknown' : null;
}
