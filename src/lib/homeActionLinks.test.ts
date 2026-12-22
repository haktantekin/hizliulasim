import assert from 'node:assert/strict';
import test from 'node:test';

import { homeAccessibilityItems, homeGuideItems, homeServiceItems } from './homeActionLinks.ts';

test('ana sayfa rehber bağlantılarını üstte, günlük servis bağlantılarını içerik akışında gruplar', () => {
  assert.deepEqual(homeGuideItems.map((item) => item.href), [
    '/ulasim-rehberi',
    '/yol-tarifi',
    '/otobus-hatlari',
    '/otobus-duraklari',
    '/minibus-hatlari',
    '/vapur-hatlari',
    '/rayli-sistemler',
  ]);
  assert.deepEqual(homeServiceItems.map((item) => item.href), [
    '/ulasim-ucreti-hesaplama',
    '/otopark-ucretleri',
    '/sarj-istasyonlari',
    '/tuvaletler',
    '#yakindaki-eczaneler',
    '/iletisim',
  ]);
  assert.deepEqual(homeAccessibilityItems.map((item) => item.href), [
    '/engelsiz-erisim/engelsiz-mekanlar',
    '/engelsiz-erisim/engelsiz-otoparklar',
    '/engelsiz-erisim/engelsiz-rota',
  ]);
});
