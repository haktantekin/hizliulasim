import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { androidAppLink, appleBannerContent, appStores, hasAndroidApp, mobileAgents, mobilePlatform } from './mobileDownload.ts';

test('only the matching installed Android package enables Open in app', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../../public/manifest.webmanifest', import.meta.url), 'utf8'));
  const app = { platform: 'play', id: 'com.hizliulasim.app' };
  assert.deepEqual(manifest.related_applications, [app]);
  const android = { userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 };
  const installed = { ...android, getInstalledRelatedApps: async () => [app] };
  assert.equal(await hasAndroidApp(installed), true);
  assert.equal(await hasAndroidApp({ ...installed, userAgent: android.userAgent + ' HizliUlasimAndroid/1' }), false);
  assert.equal(await hasAndroidApp(android), false);
  assert.equal(await hasAndroidApp({ ...android, getInstalledRelatedApps: async () => { throw new Error(); } }), false);
  for (const results of [[], [{...app, platform: 'webapp'}], [{...app, id: 'other'}]]) {
    assert.equal(await hasAndroidApp({ ...android, getInstalledRelatedApps: async () => results }), false);
  }
});

test('Android keeps the current page, direction and stop with a fixed package and store fallback', () => {
  const page = new URL('https://hizliulasim.com/otobus-hatlari/89m?yon=G&durak=401351');
  assert.equal(androidAppLink(page), 'intent://hizliulasim.com/otobus-hatlari/89m?yon=G&durak=401351'
    + '#Intent;scheme=https;package=com.hizliulasim.app;S.browser_fallback_url=https%3A%2F%2Fhizliulasim.com%2Fmobil-indir;end');
  page.hash = '#Intent;package=other;end';
  assert.ok(!androidAppLink(page).includes('other'));
  page.hash = '#canli-araclar';
  assert.ok(androidAppLink(page).includes('#canli-araclar#Intent;'));
});

test('only Safari uses Apple’s native banner and its argument stays on a public page', () => {
  assert.ok(mobileAgents.safari.test('Mozilla/5.0 (iPhone) Version/18.0 Mobile/15E148 Safari/604.1'));
  assert.ok(!mobileAgents.safari.test('Mozilla/5.0 (iPhone) CriOS/132.0 Mobile/15E148 Safari/604.1'));
  assert.equal(appleBannerContent('/otobus-hatlari/89m'), 'app-id=6848226611, app-argument=https://hizliulasim.com/otobus-hatlari/89m');
  assert.equal(appleBannerContent('/profil'), 'app-id=6848226611');
  assert.equal(appleBannerContent('//other.com'), 'app-id=6848226611');
});

test('iPhone and desktop-mode iPad open the Hızlı Ulaşım App Store listing', () => {
  for (const userAgent of ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'Mozilla/5.0 (iPad; CPU OS 17_0)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)']) {
    assert.equal(mobilePlatform({ userAgent, maxTouchPoints: 5 }), 'ios');
  }
  assert.equal(appStores.ios.url, 'https://apps.apple.com/tr/app/id6848226611');
});

test('Android phones and tablets open the correct Google Play listing', () => {
  for (const userAgent of ['Mozilla/5.0 (Linux; Android 14; Pixel 7) Mobile', 'Mozilla/5.0 (Linux; Android 13; Tablet)']) {
    assert.equal(mobilePlatform({ userAgent, maxTouchPoints: 5 }), 'android');
    assert.equal(mobileAgents.app.test(userAgent), false);
  }
  assert.equal(appStores.android.url, 'https://play.google.com/store/apps/details?id=com.hizliulasim.app&hl=tr&pli=1');
});

test('desktop, touch laptops and unknown devices keep the store choice', () => {
  assert.equal(mobilePlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', maxTouchPoints: 0 }), null);
  for (const userAgent of ['', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Windows Phone 10.0; Android 6.0']) {
    assert.equal(mobilePlatform({ userAgent, maxTouchPoints: 5 }), null);
  }
});

test('the app and Android WebView do not advertise an app download', () => {
  assert.equal(mobileAgents.app.test('Mozilla/5.0 (Linux; Android 15) Mobile Safari/537.36 HizliUlasimAndroid/1'), true);
  assert.equal(mobileAgents.app.test('Mozilla/5.0 (Linux; Android 14; SM-A556B; wv) AppleWebKit/537.36'), true);
  assert.equal(mobileAgents.app.test('HizliUlasim/1 CFNetwork'), true);
  assert.equal(mobileAgents.app.test('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile Safari/604.1'), false);
});
