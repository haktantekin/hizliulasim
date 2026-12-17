import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';

import { prepareStopAssets } from './build-stop-assets.mjs';
import * as runNext from './run-next.mjs';

test('uses the stable webpack compiler for the production build command', () => {
  const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(packageJson.scripts.build, 'node scripts/run-next.mjs build --webpack');
});

test('does not pass the system CA as a worker-incompatible Node flag', () => {
  assert.deepEqual(
    runNext.buildNextNodeArgs({
      supportsSystemCa: true,
      nextBin: 'next-bin',
      command: 'build',
      args: ['--webpack'],
    }),
    ['next-bin', 'build', '--webpack'],
  );
});

test('enables the system CA through the environment for runtime commands', () => {
  assert.deepEqual(
    runNext.buildNextEnvironment({ command: 'dev', supportsSystemCa: true, env: { EXISTING: 'preserved' } }),
    { EXISTING: 'preserved', NODE_USE_SYSTEM_CA: '1' },
  );
});

test('leaves the environment unchanged for builds and unsupported Node versions', () => {
  assert.deepEqual(
    runNext.buildNextEnvironment({ command: 'build', supportsSystemCa: true, env: { EXISTING: 'preserved' } }),
    { EXISTING: 'preserved' },
  );
  assert.deepEqual(
    runNext.buildNextEnvironment({ command: 'dev', supportsSystemCa: false, env: { EXISTING: 'preserved' } }),
    { EXISTING: 'preserved' },
  );
});

test('build bundles only verified immutable stop assets and tolerates offline or damaged sources', async t => {
  const root = await mkdtemp(join(tmpdir(), 'stop-assets-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const output = join(root, 'build', 'stop-assets');
  const env = { IETT_STATIC_BASE_URL: 'https://test.invalid/iett', TRANSIT_DATA_BASE_URL: 'https://test.invalid/transit/' };
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const store = new Map();
  const expected = new Map();
  for (const [source, file] of [['iett', 'directory.json.gz'], ['transit', 'content-links.json.gz']]) {
    const support = gzipSync(source);
    const manifest = Buffer.from(JSON.stringify({
      version: 'current-1', files: { [file]: { bytes: support.length, sha256: hash(support) } },
    }));
    store.set('/' + source + '/current.json', JSON.stringify({ version: 'current-1', manifestSha256: hash(manifest) }));
    store.set('/' + source + '/versions/current-1/manifest.json', manifest);
    store.set('/' + source + '/versions/current-1/' + file, support);
    for (const bytes of [manifest, support]) expected.set(hash(bytes) + '.bin', bytes);
  }
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push([url.pathname, options.redirect]);
    return new Response(store.get(url.pathname));
  };
  await prepareStopAssets({ root, env, fetcher });
  assert.equal(calls.length, 6);
  assert.ok(calls.every(([path, redirect]) => store.has(path) && redirect === 'error'));
  assert.deepEqual((await readdir(output)).sort(), [...expected.keys()].sort());
  for (const [name, bytes] of expected) assert.deepEqual(await readFile(join(output, name)), bytes);

  const manifestPath = '/transit/versions/current-1/manifest.json';
  const directory = '/iett/versions/current-1/directory.json.gz';
  store.set(manifestPath, Buffer.from('{"version":"changed"}'));
  store.set(directory, Buffer.alloc(store.get(directory).length));
  await prepareStopAssets({ root, env, fetcher });
  assert.deepEqual(await readdir(output), [hash(store.get('/iett/versions/current-1/manifest.json')) + '.bin']);
  store.set(directory, Buffer.alloc(1_000));
  await prepareStopAssets({ root, env, fetcher });
  assert.equal((await readdir(output)).length, 1);
  await prepareStopAssets({ root, env, fetcher: async () => { throw new Error('offline'); } });
  assert.deepEqual(await readdir(output), []);
});
