import assert from 'node:assert/strict';
import test from 'node:test';

import { homeAccessibilityItems, homeGuideItems, homeServiceItems } from './homeActionLinks.ts';

test('ana sayfa ulaşım kartlarını rehber, günlük hizmetler ve engelsiz erişim sırasıyla gösterir', () => {
  assert.deepEqual(homeGuideItems.map((item) => item.href), [
    '/ulasim-rehberi',
    '/yol-tarifi',
    '/otobus-hatlari',
    '/minibus-hatlari',
    '/vapur-hatlari',
    '/rayli-sistemler',
    '/ulasim-ucreti-hesaplama',
  ]);
  assert.deepEqual(homeServiceItems.map((item) => item.href), [
    '/ulasim-durumu',
    '/sarj-istasyonlari',
    '/benzin-istasyonlari',
    '/otopark-ucretleri',
    '/kent-lokantalari',
    '/tuvaletler',
    '#yakindaki-eczaneler',
    '/saglik-ocaklari',
    '/atmler',
    '/kargo-teslimat-noktalari',
    '/ucretsiz-wifi-noktalari',
    '/halk-ekmek-bufeleri',
    '/taksi-duraklari',
    '/semt-pazarlari',
    '/iletisim',
  ]);
  assert.deepEqual(homeAccessibilityItems.map((item) => item.href), [
    '/engelsiz-erisim/engelsiz-mekanlar',
    '/engelsiz-erisim/engelsiz-otoparklar',
    '/engelsiz-erisim/engelsiz-rota',
  ]);
});
