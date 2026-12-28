import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { triggerRedirectDeploy } from './redirectDeploy.ts';

test('only a signed CMS request may queue a rebuild, with no duplicate jobs or Vercel requests', async t => {
  const rebuildDirectory = await mkdtemp(join(tmpdir(), 'hu-redirect-'));
  t.after(async () => {
    await unlink(join(rebuildDirectory, 'redirects.pending'));
    await rmdir(rebuildDirectory);
  });
  const config = {
    rebuildDirectory, configuredSecret: 'test', deployHookUrl: '', providedSecret: 'test',
    fetchImpl: async () => { throw new Error('Unexpected Vercel call'); },
  };
  assert.equal((await triggerRedirectDeploy({ ...config, providedSecret: '' })).status, 401);
  assert.deepEqual(await readdir(rebuildDirectory), []);
  assert.equal((await triggerRedirectDeploy(config)).status, 202);
  assert.equal((await triggerRedirectDeploy(config)).status, 202);
  assert.deepEqual(await readdir(rebuildDirectory), ['redirects.pending']);
  assert.equal((await triggerRedirectDeploy({ ...config, rebuildDirectory: join(rebuildDirectory, 'missing') })).status, 503);
});

const require = createRequire(import.meta.url);
const {
  buildRedirectManifest,
  loadRedirectManifest,
  loadRedirectManifestWithFallback,
} = require('./redirectManifest.ts') as typeof import('./redirectManifest');

test('the offline manifest preserves article, train and bus moves without extra hops', async () => {
  const { manifest, usedFallback } = await loadRedirectManifestWithFallback({
    attempts: 1,
    minimumRules: 100,
    fallbackPayload: require('../data/redirects.snapshot.json'),
    fetchImpl: async () => new Response('<html>Service unavailable</html>'),
  });
  assert.equal(usedFallback, true);
  const rules = new Map(manifest.map(rule => [rule.source, rule.destination]));
  assert.equal(rules.get('/ulasim-rehberi/bodrumdan-datcaya'), '/ulasim-rehberi/ilceler/bodrumdan-datcaya');
  assert.equal(rules.get('/saat-bilgileri/istanbul-ankara-hizli-tren-saatleri'), '/saat-bilgileri/istanbul-ankara-tren-saatleri');
  assert.equal(rules.get('/deniz-ulasimi/54e'), '/otobus-hatlari/54e');
  for (const target of rules.values()) {
    assert.equal(new URL(target, 'https://hizliulasim.com').origin, 'https://hizliulasim.com');
    assert.ok(!rules.has(target), target);
  }
});

test('builds permanent redirects and removes unsafe or looping records', () => {
  const redirects = buildRedirectManifest([
    { source: '/eski-sayfa', destination: '/yeni-sayfa/' },
    { source: '/tam-url', destination: 'http://www.hizliulasim.com/yeni-hedef/' },
    { source: '/dongu', destination: 'https://hizliulasim.com/dongu' },
    { source: '/yerel', destination: 'http://localhost:3000/hedef' },
    { source: '/gecersiz', destination: 'javascript:alert(1)' },
  ]);

  assert.deepEqual(redirects, [
    { source: '/eski-sayfa', destination: '/yeni-sayfa', statusCode: 301 },
    { source: '/tam-url', destination: '/yeni-hedef', statusCode: 301 },
    { source: '/yerel', destination: '/hedef', statusCode: 301 },
  ]);
});

test('loads the complete redirect list with one CMS request', async () => {
  let requestCount = 0;
  let requestedUrl = '';
  const redirects = await loadRedirectManifest({
    fetchImpl: async (input) => {
      requestCount += 1;
      requestedUrl = String(input);
      return new Response(JSON.stringify([
        { source: '/bir', destination: '/iki' },
        { source: '/uc', destination: '/dort' },
      ]));
    },
  });

  assert.equal(requestCount, 1);
  assert.equal(new URL(requestedUrl).searchParams.has('source'), false);
  assert.deepEqual(redirects, [
    { source: '/bir', destination: '/iki', statusCode: 301 },
    { source: '/uc', destination: '/dort', statusCode: 301 },
  ]);
});

test('retries a transient CMS failure before returning the manifest', async () => {
  let requestCount = 0;
  const redirects = await loadRedirectManifest({
    attempts: 2,
    retryDelayMs: 0,
    fetchImpl: async () => {
      requestCount += 1;
      if (requestCount === 1) return new Response('unavailable', { status: 503 });
      return new Response(JSON.stringify([{ source: '/eski', destination: '/yeni' }]));
    },
  });

  assert.equal(requestCount, 2);
  assert.deepEqual(redirects, [
    { source: '/eski', destination: '/yeni', statusCode: 301 },
  ]);
});

test('uses a validated snapshot when the CMS manifest cannot be refreshed', async () => {
  const result = await loadRedirectManifestWithFallback({
    attempts: 1,
    minimumRules: 2,
    fallbackPayload: [
      { source: '/bir', destination: '/iki' },
      { source: '/uc', destination: '/dort' },
    ],
    fetchImpl: async () => new Response('unavailable', { status: 503 }),
  });

  assert.equal(result.usedFallback, true);
  assert.ok(result.refreshError instanceof Error);
  assert.deepEqual(result.manifest, [
    { source: '/bir', destination: '/iki', statusCode: 301 },
    { source: '/uc', destination: '/dort', statusCode: 301 },
  ]);
});
