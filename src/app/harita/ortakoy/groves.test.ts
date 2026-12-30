import { strict as assert } from 'node:assert';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { districts, inOrtakoy, landmarkCenter } from './istanbul.ts';
import regions from './district-borders.json' with { type: 'json' };
import { detailDistrict } from './district-borders.ts';
import { treeStore } from './groves.ts';
import { tileBytes } from './tree-grid.ts';
import { facadePattern, windowBay } from './windows.ts';
import groves from './groves.json' with { type: 'json' };

const names = Object.keys(districts) as Array<keyof typeof districts>;
const packaged = new URL('../../../../data/istanbul-map/istanbul-details.bin', import.meta.url);
const archive = existsSync(packaged) ? packaged : new URL('../../../../.tmp/istanbul-test/mobile-opt/istanbul-details.bin', import.meta.url);
const source = existsSync(archive) ? readFileSync(archive) : null;

test('all 39 shortcuts and the multipart district boundaries resolve correctly', () => {
  assert.equal(new Set(regions.map((r) => r.district)).size, 39);
  for (const name of names) {
    const [lng, lat] = districts[name];
    assert.equal(detailDistrict(lng, lat), name);
    assert.equal(inOrtakoy(lng, lat, 16.45), false);
  }
  assert.equal(detailDistrict(...landmarkCenter), 'Beşiktaş');
  assert.ok(inOrtakoy(...landmarkCenter, 16));
  assert.equal(detailDistrict(32.86, 39.93), undefined);
});

test('tree pages are contiguous and have fixed decoded sizes', () => {
  let position = 0;
  let count = 0;
  const pop = Uint8Array.from({ length: 256 }, (_, i) => i.toString(2).split('1').length - 1);
  for (const [start, length] of Object.values(groves.index).sort((a, b) => a[0] - b[0])) {
    assert.equal(position, start);
    if (source) {
      const page = gunzipSync(source.subarray(start, start + length));
      assert.ok(page.length > 16 * tileBytes);
      for (const byte of page.subarray(0, 16 * tileBytes)) count += pop[byte];
    }
    position += length;
  }
  if (source) {
    assert.equal(position, source.length);
    assert.ok(count > 1000000);
  }
});

test(
  'all 39 districts draw nearby trees within budget and reuse pages across three tours',
  { skip: !source },
  async () => {
    let requests = 0;
    const load = async (o: number, l: number) => {
      requests++;
      return new Uint8Array(source!.subarray(o, o + l));
    };
    const mobileStore = treeStore(load);
    const desktopStore = treeStore(load);
    for (const name of names) {
      const origin = districts[name];
      const mobile = await mobileStore.localTrees(origin, true);
      const desktop = await desktopStore.localTrees(origin, false);
      assert.ok(mobile.length <= 1100 && desktop.length <= 3200);
      assert.ok(
        mobile.some(([x, y]) => Math.abs(x) < 130 && Math.abs(y) < 220),
        name,
      );
      assert.ok(mobile.every(([x, y, n]) => Math.hypot(x, y) <= 680 && n >= 0 && n < 16));
      const visible = new Set(desktop.map((p) => p.join(':')));
      assert.ok(mobile.every((p) => visible.has(p.join(':'))));
      assert.deepEqual(mobile, await mobileStore.localTrees(origin, true));
    }
    const initial = requests;
    for (let i = 0; i < 2; i++) for (const name of names) await mobileStore.localTrees(districts[name], true);
    assert.equal(requests, initial);
    assert.ok(mobileStore.size() <= 64);
    mobileStore.clear();
    assert.equal(mobileStore.size(), 0);
  },
);

test('the visible area releases old pins and trees but keeps compressed pages for the return trip', { skip: !source }, async () => {
  let requests = 0;
  const store = treeStore(async (o, n) => {
    requests++;
    return new Uint8Array(source!.subarray(o, o + n));
  });
  const corners = ([x, y]: [number, number]): [number, number][] => [
    [x - 0.0025, y + 0.0025],
    [x + 0.0025, y + 0.0025],
    [x + 0.0025, y - 0.0025],
    [x - 0.0025, y - 0.0025],
  ];
  const west = districts.Kadıköy;
  const east = districts.Şile;
  const full = await store.localTrees(west, true);
  const local = await store.localTrees(west, true, undefined, corners(west));
  assert.ok(local.length && local.length < full.length);
  assert.ok(local.every(([x, y]) => Math.abs(x) < 240 && Math.abs(y) < 300));
  const pins = store.visiblePlaces(corners(west));
  assert.ok(pins.some(([, , type]) => type === 'bus_stop'));
  assert.ok(pins.some(([, , type]) => type !== 'bus_stop'));
  assert.deepEqual(await store.localTrees(east, true, undefined, corners(east), false), []);
  assert.ok(store.visiblePlaces(corners(east)).length);
  assert.deepEqual(store.visiblePlaces(corners(west)), []);
  assert.ok(store.decoded() > 0 && store.decoded() <= 4);
  store.release();
  assert.equal(store.decoded(), 0);
  assert.equal(store.visiblePlaces(corners(east)).length, 0);
  const before = requests;
  assert.deepEqual(await store.localTrees(west, true, undefined, corners(west)), local);
  assert.deepEqual(store.visiblePlaces(corners(west)), pins);
  assert.equal(requests, before);
});

test('interrupted and corrupt pages never poison the next request', { skip: !source }, async () => {
  let bad = true;
  const store = treeStore(async (o, n) => new Uint8Array(bad ? [] : source!.subarray(o, o + n)), 1);
  await assert.rejects(store.localTrees(districts.Kadıköy, true), /Incomplete/);
  assert.equal(store.size(), 0);
  bad = false;
  const c = new AbortController();
  const pending = store.localTrees(districts.Kadıköy, true, c.signal);
  c.abort();
  await assert.rejects(pending);
  assert.equal(store.size(), 0);
  assert.ok((await store.localTrees(districts.Kadıköy, true)).length > 0);
  await store.localTrees(districts.Şile, true);
  assert.equal(store.size(), 1);
});

test('invalid place JSON is deferred during navigation and retried when browsing', {skip: !source}, async () => {
  let damaged = true;
  const store = treeStore(async (o, n) => {
    if (!damaged) return new Uint8Array(source!.subarray(o, o + n));
    // A valid gzip member of the indexed size with one broken JSON byte.
    const member = gzipSync(new Uint8Array(16 * tileBytes + 1));
    assert.ok(n > member.length);
    const bytes = new Uint8Array(n);
    bytes.set(member.subarray(0, 10));
    bytes[3] |= 16; // FCOMMENT with a NUL terminator
    bytes.fill(65, 10, n - member.length + 9);
    bytes.set(member.subarray(10), n - member.length + 10);
    return bytes;
  });
  const center = districts.Kadıköy;
  const [x, y] = center;
  const box: [number, number][] = [[x-.003,y+.003],[x+.003,y+.003],[x+.003,y-.003],[x-.003,y-.003]];
  await store.localTrees(center, true, undefined, box);
  assert.ok(store.decoded() > 0);
  assert.deepEqual(store.visiblePlaces(box), []);
  assert.equal(store.size(), 0);
  damaged = false;
  await store.localTrees(center, true, undefined, box);
  assert.ok(store.visiblePlaces(box).length > 0);
});

test('each zoom uses the original window detail and registers only once per map', () => {
  const registered = new Map<string, number>();
  const original = windowBay().data;
  const fake = {
    hasImage: (name: string) => registered.has(name),
    addImage(name: string, image: ReturnType<typeof windowBay>, { pixelRatio }: { pixelRatio: number }) {
      assert.ok(!registered.has(name));
      assert.deepEqual([...image.data.slice(0, 4)], [255, 239, 215, 255]);
      assert.deepEqual(image.data.slice(2112, 2116), original.slice(2112, 2116));
      registered.set(name, pixelRatio);
    },
  } as unknown as import('maplibre-gl').Map;
  assert.deepEqual(facadePattern(fake), facadePattern(fake));
  assert.deepEqual([...registered.values()], [16, 8, 4, 2, 1]);
});
