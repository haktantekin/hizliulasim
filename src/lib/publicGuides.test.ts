import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { archiveSnapshot } from './archiveSnapshot.ts';
import { articleWithBackup, savedGuide } from './publicGuides.ts';

const data = JSON.parse(gunzipSync(readFileSync('src/data/public-guides.json.gz')).toString());
const checked = Date.parse(data.checkedAt);

test('every saved guide matches a real public archive URL, article and category', async () => {
  const guides = archiveSnapshot.posts.filter(post => post.url.startsWith('/ulasim-rehberi/'));
  assert.equal(guides.length, data.posts.length);
  for (const guide of guides) {
    const post = await savedGuide(guide.url.split('/').at(-1)!, checked);
    assert.equal(post?.id, guide.id);
    assert.ok(post.content.trim().length);
    assert.ok(post.title.trim().length);
    assert.deepEqual([...post.categoryIds].sort(), [...guide.categories].sort());
  }
});

test('published updates and authoritative deletions take precedence over the emergency copy', async () => {
  const slug = 'bozkurt-yol-tarifi';
  assert.equal(await articleWithBackup(slug, async () => null), null);
  assert.equal(await articleWithBackup(slug, async () => 'new'), 'new');
  await assert.rejects(articleWithBackup('unpublished', async () => { throw new Error('503'); }), /503/);
});

test('backup expires and cannot create an unknown route', async () => {
  assert.equal(await savedGuide('unpublished', checked), null);
  assert.equal(await savedGuide('bozkurt-yol-tarifi', checked + 8 * 86400000), null);
  assert.equal(await savedGuide('bozkurt-yol-tarifi', checked - 86400000), null);
});
