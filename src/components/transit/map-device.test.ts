import test from 'node:test';
import assert from 'node:assert/strict';
import { isLowMemoryPhone, stageLineDetails, retainLineFrame, isPlannerApp, mapDownload, plannerMaps } from './map-device.ts';

test('the app picker starts on Google and keeps Istanbul 3D selectable', () => {
  assert.deepEqual(plannerMaps, [
    { label: 'Google Maps', google: true },
    { label: 'Hızlı Ulaşım 3B', google: false },
  ]);
});

test('our marked app WebViews never promote installation', () => {
  for (const userAgent of ['Android 15; wv) Mobile HizliUlasimAndroid/1', 'iPhone HizliUlasimiOS/2', 'HizliUlasim/1']) {
    assert.equal(isPlannerApp(userAgent), true);
    assert.equal(mapDownload({ userAgent, maxTouchPoints: 5 }), null);
  }
});

test('the web download link only promotes an app supporting the 3D map', () => {
  for (const userAgent of ['Android 15; wv)', 'Android Chrome/145', 'Windows NT', 'iPhone', 'Macintosh', 'Mozilla/5.0 Chrome/147', '']) {
    assert.equal(isPlannerApp(userAgent), false);
    const link = mapDownload({ userAgent, maxTouchPoints: 5 })?.href;
    if (userAgent.startsWith('Android')) assert.equal(link, '/mobil-indir');
    else if (['iPhone', 'Macintosh'].includes(userAgent)) assert.equal(link, undefined);
    else assert.ok(link?.startsWith('https://play.google.com/store/apps/details?id=com.hizliulasim.app'));
  }
});

test('low-memory phones and Android WebView must release the inactive engine', () => {
  for (const deviceMemory of [0.5, 1, 2]) {
    assert.ok(isLowMemoryPhone({ deviceMemory, userAgent: 'Linux; Android 16; wv' }));
    assert.ok(isLowMemoryPhone({ deviceMemory, userAgentData: { mobile: true } }));
  }
});

test('desktop, high memory, SSR and unknown devices are not classified as low memory', () => {
  assert.equal(isLowMemoryPhone(), false);
  assert.equal(isLowMemoryPhone({ deviceMemory: 2, userAgent: 'Windows NT 10' }), false);
  for (const deviceMemory of [undefined, NaN, -1, 0, 4, 6, 8, 16]) {
    assert.equal(isLowMemoryPhone({ deviceMemory, userAgent: 'Android' }), false);
  }
});

test('only mobile memory hints up to 4 GB stage details without changing engine retention', () => {
  for (const deviceMemory of [0.5, 1, 2, 4]) {
    assert.ok(stageLineDetails({ deviceMemory, userAgent: 'Linux; Android 16; wv' }));
    assert.equal(stageLineDetails({ deviceMemory, userAgent: 'Windows NT 10' }), false);
  }
  for (const deviceMemory of [0, undefined, NaN, 8, 16])
    assert.equal(stageLineDetails({ deviceMemory, userAgentData: { mobile: true } }), false);
});

test('keep the first map frame in WebKit without retaining Android or desktop Chromium buffers', () => {
  for (const prefix of ['iPhone', 'Macintosh', 'iPad'])
    assert.ok(retainLineFrame('Mozilla/5.0 (' + prefix + ') AppleWebKit/605.1.15 Version/26.0 Safari/604.1'));
  assert.ok(retainLineFrame('iPhone AppleWebKit/605.1.15 CriOS/159.1 Mobile/15E148'));
  for (const ua of ['Android 16; wv AppleWebKit/537.36 Chrome/159', 'AppleWebKit/537.36 Chrome/159.0', 'Firefox/130.0'])
    assert.equal(retainLineFrame(ua), false);
});
