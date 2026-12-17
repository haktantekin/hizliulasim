import assert from 'node:assert/strict';
import test from 'node:test';
import { buildArticleContent } from './articleToc.ts';
import { buildGuideNavigation } from './guideQuickLinks.ts';

function render(slug: string, input: string) {
  const { html, headings } = buildArticleContent(input);
  const result = buildGuideNavigation(slug, headings, html);
  assert.ok(result.links.length <= 3);
  for (const { href } of result.links) {
    if (href.startsWith('#')) assert.ok(result.html.includes(`id="${href.slice(1)}"`));
  }
  assert.deepEqual(buildGuideNavigation(slug, headings, result.html), result);
  return result;
}

test('Emaar jumps to the bus list, not a later FAQ, without assuming all sections are present', () => {
  const { links } = render('emaar-avm-nasil-gidilir',
    '<h3>Emaar AVM’ye Giden Otobüsler</h3><h2>Emaar AVM’ye Hangi Otobüsler Gidiyor?</h2>');
  assert.deepEqual(links, [{ label: 'Otobüsler', href: '#emaar-avmye-giden-otobusler' }]);
});

test('direct block lookup uses the hospital table and falls back to the matching heading', () => {
  const slug = 'cam-ve-sakura-devlet-hastanesi';
  const heading = '<h2>Şehir Hastanesi Metro İstasyonu’ndan Hastane Bloklarına Nasıl Gidilir?</h2>';
  const table = '<figure class="wp-block-table"><table><thead><tr><th>Blok</th><th>Hastane</th></tr></thead></table></figure>';
  const result = render(slug, heading + table);
  assert.equal(result.links[0].href, '#rehber-hastane-bloklari');
  assert.ok(result.html.includes('wp-block-table'));
  const fallback = render(slug, heading);
  assert.match(fallback.links[0].href, /-hastane-bloklarina-/);
  assert.deepEqual(render(slug, table), { html: table, links: [] });
});

test('the fare action is available in the navigation and in the cost section', () => {
  const result = render('kadikoyden-uskudara',
    '<h2>Kadıköy’den Üsküdar’a Marmaray, Otobüs ve Vapur Karşılaştırması</h2><h2>En Ekonomik Seçenek Hangisi?</h2>');
  assert.equal(result.links[1].href, '/ulasim-ucreti-hesaplama');
  assert.equal(result.html.match(/ulasim-ucreti-hesaplama/g)?.length, 1);
});

test('general shortcuts only appear on longer articles with relevant sections', () => {
  const body = '<h2>En Kolay Ulaşım Hangisi?</h2><h2>Stada Giden Otobüs Hatları</h2>';
  assert.deepEqual(render('stat', body).links, []);
  assert.equal(render('stat', body + '<h3>Diğer bilgiler</h3>'.repeat(6)).links.length, 2);
});
