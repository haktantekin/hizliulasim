import assert from 'node:assert/strict';
import test from 'node:test';

import {
  homeAccessibilityItems, homeContact, homeGuideItems, homeLineItems, homeServiceItems, visibleToolCount,
} from './homeActionLinks.ts';
import { drawerContact, drawerGroups } from './siteNavigation.ts';

test('ana sayfa ve sol menüde ulaşım araçları blog yazılarından önce gelir', () => {
  const [lines, tools, blog] = drawerGroups;
  assert.deepEqual(drawerGroups.map(group => group.label), ['Hatlar ve Seferler', 'Araçlar ve Hizmetler', 'Blog Yazıları']);
  assert.deepEqual(homeLineItems.slice(0, -1), lines.items);
  assert.equal(homeLineItems.at(-1)?.href, '/ulasim-durumu');
  assert.deepEqual(homeGuideItems, blog.items);
  assert.deepEqual(homeGuideItems.map(item => item.href), ['/ulasim-rehberi', '/saat-bilgileri', '/yuruyus-rotalari']);
  assert.deepEqual(homeServiceItems.map(item => item.href), tools.items.flatMap(item => {
    if (item.icon === 'accessibility') return [];
    if (item.icon === 'pharmacy') return ['#yakindaki-eczaneler'];
    return [item.href];
  }));
  assert.equal(homeServiceItems.find(item => item.icon === 'market')?.href, '/semt-pazarlari');
  assert.deepEqual(homeContact, drawerContact);
});

test('mobilde tüm bağlantılar yalnızca bir kez yer alır ve bölüm satır sonunda açılır', () => {
  const first = [...homeLineItems, ...homeServiceItems.slice(0, visibleToolCount)];
  const more = [...homeServiceItems.slice(visibleToolCount), ...homeGuideItems, ...homeAccessibilityItems, homeContact];
  assert.deepEqual(more.slice(-4).map(item => item.href), [
    '/engelsiz-erisim/engelsiz-mekanlar', '/engelsiz-erisim/engelsiz-otoparklar',
    '/engelsiz-erisim/engelsiz-rota', '/iletisim',
  ]);
  assert.equal(first.length % 2, 0);
  assert.equal(visibleToolCount % 3, 0);
  assert.equal(more.length % 2, 0);
  assert.equal(first.length + more.length, 30);
  assert.equal(new Set([...first, ...more].map(item => item.href)).size, 30);
});

test('ulaşım araçlarında öncelikli altı bağlantı başta, engelsiz erişim en sondadır', () => {
  const tools = drawerGroups.find(group => group.id === 'tools')!.items;
  assert.deepEqual(tools.slice(0, 6).map(item => item.label), [
    'Yol Tarifi', 'Ulaşım Ücret Hesaplama', 'Nöbetçi Eczaneler',
    'Benzin İstasyonları', 'Otoparklar', 'Yakınımdaki Tuvaletler',
  ]);
  assert.equal(tools.at(-1)?.href, '/engelsiz-erisim');
  assert.deepEqual(homeServiceItems.slice(0, 6).map(item => item.icon),
    ['navigation', 'calculator', 'pharmacy', 'fuel', 'parking', 'toilets']);
});
