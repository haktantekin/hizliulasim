import assert from 'node:assert/strict';
import test from 'node:test';
import { articleAuthor, articleDateText, articleDates, articleTitle, guideName } from './articlePublication.ts';
import { archiveCopy, categoryPagePath, parseCategoryPage } from '../app/[mainCategory]/[category]/categoryPagination.ts';
import { buildArticleContent } from './articleToc.ts';
import { buildArticleEntitySchema, buildSiteEntitySchema } from './entitySchema.ts';
import type { BlogPost } from '../types/WordPress';

const post: BlogPost = {
  id: 30205, slug: 'florya-ataturk-deniz-kosku', title: 'Florya Atatürk Deniz Köşkü Yol Tarifi',
  author: { id: 1, name: 'haktan' }, publishedAt: '2026-12-12T17:00:00Z',
  modifiedAt: '2026-12-02T17:51:43Z', excerpt: '', content: '', tags: [], categoryIds: [],
};
const canonicalUrl = 'https://hizliulasim.com/ulasim-rehberi/muzeler/florya-ataturk-deniz-kosku';
const graphFor = (data: BlogPost) =>
  buildArticleEntitySchema({ post: data, category: null, canonicalUrl })['@graph'] as Record<string, unknown>[];

test('WordPress GMT fields keep the publication instant and exclude pre-publication edits', () => {
  const date = '2026-12-12T20:00:00';
  const fields = { date, date_gmt: '2026-12-12T17:00:00', modified_gmt: '2026-12-02T17:51:43' };
  assert.deepEqual(articleDates(fields), { publishedAt: post.publishedAt, modifiedAt: undefined });
  assert.equal(articleDates({ ...fields, modified_gmt: fields.date_gmt }).modifiedAt, undefined);
  assert.equal(articleDates({ ...fields, modified_gmt: '2026-12-13T12:34:00Z' }).modifiedAt, '2026-12-13T12:34:00Z');
  assert.match(articleDateText(post.publishedAt), /20:00/);
  assert.equal(articleDates({ ...fields, date_gmt: '0000-00-00T00:00:00' }).publishedAt, date);
  const [article, webpage] = graphFor(post);
  for (const node of [article, webpage]) assert.equal('dateModified' in node, false);
});

test('publisher has only the supplied profile, author has only the confirmed identity', () => {
  const [org] = buildSiteEntitySchema()['@graph'] as Record<string, unknown>[];
  assert.deepEqual(org.sameAs, ['https://www.facebook.com/hizliulasim']);
  const person = { name: 'Haktan Tekin', url: 'https://haktantekin.com' };
  assert.deepEqual(articleAuthor(post.author), person);
  assert.deepEqual(articleAuthor({id: 1, name: person.name}), person);
  assert.equal(articleAuthor({id: 5, name: 'haktan'}), undefined);
  assert.equal(articleAuthor({id: 1, name: 'Bilinmeyen Yazar'}), undefined);
  assert.deepEqual(graphFor(post)[0].author, { '@type':'Person', ...person });
});

test('place table takes precedence over query and corrected location over stale custom geo', () => {
  const title = 'A Plus AVM’ye Nasıl Gidilir? Marmaray, Metro ve Otobüsler';
  const content = '<table><tr><td>Tam adı</td><td>A Plus Alışveriş Merkezi</td></tr></table>';
  const location = { latitude: 40.97656, longitude: 28.87234 };
  const schema = { about: { review: { '@type':'Review' }, aggregateRating: { '@type':'AggregateRating' }, geo: { latitude: 28.8 } } };
  const place = graphFor({ ...post, title, content, location, schema })[0].about as Record<string, unknown>;
  assert.equal(place.name, 'A Plus Alışveriş Merkezi');
  assert.equal(guideName(title), 'A Plus AVM');
  assert.equal(guideName('Akmerkez Yol Tarifi: Metro, Otobüs ve Özel Araçla Ulaşım'), 'Akmerkez');
  assert.deepEqual(place.geo, { '@type': 'GeoCoordinates', ...location });
  assert.deepEqual(place.review, schema.about.review);
  assert.deepEqual(place.aggregateRating, schema.about.aggregateRating);
});

test('article title shortens only a mode list and preserves destination and route qualifiers', () => {
  assert.equal(articleTitle('Esenler Otogarı’na Nasıl Gidilir? Metro, Otobüs ve Marmaray'), 'Esenler Otogarı’na Nasıl Gidilir?');
  assert.equal(articleTitle('Cepa AVM’ye Nasıl Gidilir? Metro ve Otobüs'), 'Cepa AVM’ye Nasıl Gidilir? Metro ve Otobüs');
  assert.equal(articleTitle('Ankara Tren Saatleri | Hızlı Ulaşım'), 'Ankara Tren Saatleri');
  assert.equal(articleTitle('Merkeze Nasıl Gidilir? Kadıköy ve Kartal'), 'Merkeze Nasıl Gidilir? Kadıköy ve Kartal');
});

test('remove duplicate H1, keep distinct content and anchor links in the article TOC', () => {
  const title = 'Galleria AVM’ye Nasıl Gidilir?';
  const { html, headings } = buildArticleContent(`<h1 class="wp-block-heading">${title}</h1><h1>Aktarma</h1><h2>Aktarma</h2>`,title);
  assert.equal(html, '<h2 id="aktarma">Aktarma</h2><h2 id="aktarma-2">Aktarma</h2>');
  assert.deepEqual(headings.map(h => h.level), [2, 2]);
  assert.equal(buildArticleContent(`<h1 id="baslik">${title}</h1>`, title).html, '<span id="baslik"></span>');
  assert.match(buildArticleContent(`<h1><a href="/yol-tarifi">${title}</a></h1>`, title).html, /href="\/yol-tarifi"/);
});

test('paginated archives preserve their canonical and describe only the current page', () => {
  const archive = { name: 'AVMler', description: 'Alışveriş merkezi rehberleri' };
  const posts = [{ title: 'A Plus AVM’ye Nasıl Gidilir?' }, { title: 'Galleria AVM Yol Tarifi' }];
  const page = archiveCopy(archive, 2, posts);
  assert.equal(page.title, 'AVMler · Sayfa 2');
  assert.match(page.description, /A Plus AVM ve Galleria AVM/);
  assert.equal(archiveCopy(archive, 1, posts).description, archive.description);
  assert.equal(categoryPagePath('/ulasim-rehberi/avmler', 1), '/ulasim-rehberi/avmler');
  assert.equal(categoryPagePath('/ulasim-rehberi/avmler', 2), '/ulasim-rehberi/avmler?page=2');
  assert.equal(parseCategoryPage('0'), null);
  assert.equal(parseCategoryPage(['1','2']), null);
});

test('invalid guide coordinates cannot leak via a manual place override', () => {
  const address = { addressLocality: 'Üsküdar', addressCountry: 'TR' };
  for (const id of [26667, 26678, 26670, 26673, 26681]) {
    const schema = { about: { address, geo: { latitude: '29.0682', longitude: '41.0269' } } };
    const place = graphFor({ ...post, id, schema })[0].about as Record<string, unknown>;
    assert.equal(place.geo, undefined);
    assert.equal((place.address as Record<string, unknown>).addressLocality, 'Üsküdar');
  }
  const geo = { latitude: -20.4302, longitude: 57.6836 };
  const abroad = graphFor({ ...post, schema: { about: { geo } } })[0].about as Record<string, unknown>;
  assert.deepEqual(abroad.geo, geo);
});
