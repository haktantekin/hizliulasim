import { gzipSync } from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Compression } from 'pmtiles';
import { unpackPage, unpackTile } from './line-archive.ts';

test('map pages preserve offset data with both compact and streaming decoders', async () => {
  for (const n of [1745, 131072, 131073]) {
    const data = Uint8Array.from({ length: n }, (_, i) => i % 213);
    const gzip = gzipSync(data);
    const block = new Uint8Array(gzip.length + 24);
    block.set(gzip, 13);
    const page = block.subarray(13, 13 + gzip.length);
    assert.deepEqual(await unpackPage(page), data);
    assert.deepEqual(new Uint8Array(await unpackTile(page.slice().buffer, Compression.Gzip)), data);
  }
});

test('raw tiles take no extra buffer and unsupported encodings fail', async () => {
  const data = new ArrayBuffer(6);
  assert.equal(await unpackTile(data, Compression.None), data);
  await assert.rejects(unpackTile(data, Compression.Gzip));
  await assert.rejects(unpackTile(data, Compression.Brotli));
});
