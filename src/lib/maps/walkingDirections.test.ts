import assert from 'node:assert/strict';
import test from 'node:test';
import { walkingDirectionsLink } from './walkingDirections.ts';

const destination = { latitude: 41.015, longitude: 28.975 };

test('walking directions keep both endpoints in the Android WebView, without a popup', () => {
  for (const ua of ['Android 14; wv)', 'Android HizliUlasimAndroid/1']) {
    const link = walkingDirectionsLink(destination, { latitude: 41, longitude: 29 }, ua);
    assert.equal(link.target, '_self');
    const url = new URL(link.href);
    assert.equal(url.origin + url.pathname, 'https://maps.google.com/maps/dir/');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      api: '1', origin: '41,29', destination: '41.015,28.975', travelmode: 'walking',
    });
  }
});

test('toilet directions leave the starting point to Maps', () => {
  for (const ua of ['Android; wv', 'Mozilla/5.0 (iPhone)', 'Chrome']) {
    const link = walkingDirectionsLink(destination, undefined, ua);
    const url = new URL(link.href);
    assert.equal(url.hostname, ua.includes('wv') ? 'maps.google.com' : 'www.google.com');
    assert.equal(link.target, ua.includes('wv') ? '_self' : '_blank');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      api: '1', destination: '41.015,28.975', travelmode: 'walking',
    });
  }
});
