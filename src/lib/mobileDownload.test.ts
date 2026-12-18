import assert from 'node:assert/strict';
import test from 'node:test';
import { appStores, mobileAgents, mobilePlatform } from './mobileDownload.ts';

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
