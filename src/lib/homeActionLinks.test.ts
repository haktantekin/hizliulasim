import assert from 'node:assert/strict';
import test from 'node:test';

import { homeAdditionalGroups, homePrimaryGroups } from './homeActionLinks.ts';
import { headerDrawerItems } from './siteNavigation.ts';

const first = homePrimaryGroups.flat();
const more = homeAdditionalGroups.flat();

test('mobilde ilk bölümde rehberler, toplu taşıma ve araç hizmetleri yer alır', () => {
  assert.deepEqual(homePrimaryGroups.map(group => group.map(item => item.href)), [
    ['/ulasim-rehberi', '/yol-tarifi', '/saat-bilgileri', '/yuruyus-rotalari', '/ulasim-ucreti-hesaplama', '/ulasim-durumu'],
    ['/otobus-hatlari', '/minibus-hatlari', '/vapur-hatlari', '/rayli-sistemler'],
    ['/taksi-duraklari', '/otopark-ucretleri', '/sarj-istasyonlari', '/benzin-istasyonlari'],
  ]);
  for (const icon of ['clock', 'walking']) {
    assert.deepEqual(first.find(item => item.icon === icon), headerDrawerItems.find(item => item.icon === icon));
  }
});
test('açılan bölüm diğer hizmetleri ve engelsiz erişim bağlantılarını korur', () => {
  assert.deepEqual(homeAdditionalGroups.map(group => group.map(item => item.href)), [
    ['#yakindaki-eczaneler', '/saglik-ocaklari', '/tuvaletler', '/ucretsiz-wifi-noktalari'],
    ['/kent-lokantalari', '/halk-ekmek-bufeleri', '/semt-pazarlari'],
    ['/atmler', '/kargo-teslimat-noktalari', '/iletisim'],
    ['/engelsiz-erisim/engelsiz-mekanlar', '/engelsiz-erisim/engelsiz-otoparklar', '/engelsiz-erisim/engelsiz-rota'],
  ]);
  assert.ok(Math.abs(first.length - more.length) <= 1);
  assert.equal(new Set([...first, ...more].map(item => item.href)).size, 27);
});
