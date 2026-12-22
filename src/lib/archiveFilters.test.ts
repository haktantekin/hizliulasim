import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveArchiveFilters, archiveFilterPath } from './archiveFilters.ts';
import { categoryPagePath } from '../app/[mainCategory]/[category]/categoryPagination.ts';

const guide = { id: 37, slug: 'ulasim-rehberi' };
const hours = { id: 6, slug: 'saat-bilgileri' };
const tags = [
  { id: 25, slug: 'istanbul', name: 'İstanbul' },
  { id: 30, slug: 'ankara', name: 'Ankara' },
  { id: 511, slug: 'tren-seferleri', name: 'Tren Seferleri' },
  { id: 512, slug: 'servis-saatleri', name: 'Servis Saatleri' },
];
const children = [
  { id: 38, slug: 'avmler', name: 'AVMler', parentId: 37, postCount: 53, description: '' },
  { id: 510, slug: 'yuruyus', name: 'Yürüyüş', parentId: 509, postCount: 6, description: '' },
];

test('guide city and child category are independent, and persist through pagination', () => {
  const both = resolveArchiveFilters(guide, children, tags, { il: 'ankara', kategori: 'avmler' })!;
  assert.equal(both.categoryId, 38);
  assert.equal(both.tagId, 30);
  assert.deepEqual(both.cities.map(c => c.name), ['Ankara', 'İstanbul']);
  assert.deepEqual(both.categories.map(c => c.slug), ['avmler']);
  const first = archiveFilterPath(guide.slug, both.selection);
  assert.equal(first, '/ulasim-rehberi/avmler?il=ankara');
  assert.equal(categoryPagePath(first, 2), first + '&page=2');
  assert.equal(categoryPagePath(first, 1), first);
  const city = resolveArchiveFilters(guide, children, tags, { il: 'istanbul' })!;
  assert.equal(city.categoryId, 37);
  assert.equal(city.tagId, 25);
  const category = resolveArchiveFilters(guide, children, tags, { kategori: 'avmler' })!;
  assert.equal(category.categoryId, 38);
  assert.equal(category.tagId, undefined);
  assert.equal(archiveFilterPath(guide.slug, category.selection), '/ulasim-rehberi/avmler');
});

test('guide picker separates foreign destinations and ignores unrelated tags', () => {
  const more = [...tags, { id: 59, name: 'Kıbrıs', slug: 'kibris' }, { id: 99, name: 'Haber', slug: 'haber' }];
  const filters = resolveArchiveFilters(guide, children, more, { il: 'kibris' })!;
  assert.equal(filters.tagId, 59);
  assert.deepEqual(filters.abroad.map(c => c.name), ['Kıbrıs']);
  assert.deepEqual(filters.cities.map(c => c.name), ['Ankara', 'İstanbul']);
});

test('schedules only offer the two supported tags and never apply city', () => {
  for (const tag of tags.slice(2)) {
    const options = resolveArchiveFilters(hours, children, tags, { il: 'ankara', kategori: tag.slug })!;
    assert.deepEqual(options.cities, []);
    assert.deepEqual(options.categories.map(c => c.name), ['Tren Saatleri', 'Servis Saatleri']);
    assert.equal(options.tagId, tag.id);
    assert.equal(options.categoryId, 6);
    assert.equal(archiveFilterPath(hours.slug, options.selection), '/saat-bilgileri?kategori=' + tag.slug);
  }
});

test('unrelated, repeated or foreign filter values cannot escape the archive', () => {
  for (const query of [{ il: 'servis-saatleri', kategori: 'yuruyus' }, { il: ['ankara'], kategori: '6' }]) {
    const filters = resolveArchiveFilters(guide, children, tags, query)!;
    assert.equal(archiveFilterPath(guide.slug, filters.selection), '/ulasim-rehberi');
    assert.equal(filters.categoryId, guide.id);
    assert.equal(filters.tagId, undefined);
  }
  assert.equal(resolveArchiveFilters({ id: 8, slug: 'otobus-hatlari' }, [], tags, {}), null);
});
