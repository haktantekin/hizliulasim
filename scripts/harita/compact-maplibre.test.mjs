import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import adapt from './compact-maplibre.cjs';

const require = createRequire(import.meta.url);
const source = readFileSync(require.resolve('maplibre-gl'), 'utf8');

test('the installed UMD entry is supported and unrecognized releases are untouched', () => {
  const adjusted = adapt(source);
  assert.notEqual(adjusted, source);
  const marker = 'define("shared"';
  const shared = s => s.slice(s.indexOf(marker), s.indexOf('define("worker"'));
  const index = s => s.slice(s.indexOf('define("index"'));
  // Everything except the mobile allocation branches stays byte-for-byte identical.
  const restored = shared(adjusted)
    .replace(';if(huCompact&&this.arrayBuffer&&this.arrayBuffer.transferToFixedLength){this.arrayBuffer=this.arrayBuffer.transferToFixedLength(this.capacity*this.bytesPerElement);this._refreshViews();}else{' +
      'this.arrayBuffer=new ArrayBuffer(this.capacity*this.bytesPerElement);const e=this.uint8;this._refreshViews(),e&&this.uint8.set(e);}',
      ',this.arrayBuffer=new ArrayBuffer(this.capacity*this.bytesPerElement);const e=this.uint8;this._refreshViews(),e&&this.uint8.set(e);')
    .replace('huCompact&&this.arrayBuffer&&this.arrayBuffer.byteLength&&this.arrayBuffer.transferToFixedLength?this.arrayBuffer.transferToFixedLength(0):', '')
    .replace('function(t,huCompact)', 'function(t)')
    .replace('huCompact?Math.max(t,2*this.capacity,32):', '')
    .replace('huCompact&&this.arrayBuffer.transferToFixedLength?this.arrayBuffer.transferToFixedLength(this.length*this.bytesPerElement):', '');
  assert.equal(restored === shared(source), true);
  assert.equal(index(adjusted), index(source));
  for (const change of ['/v5.24.1/LICENSE.txt', 'modules.shared(sharedModule);', 'new Worker(', 'freeBufferAfterUpload(){this.arrayBuffer=',
    'const n=l.encode(i),a=[];for(let e=0;e<s.length;e++)',
    'this.capacity*this.bytesPerElement);const e=this.uint8;', 'Math.floor(5*this.capacity)', 'this.arrayBuffer.slice(0,this.length*this.bytesPerElement)',
    'for(const t of u[i]){const i=t[0];', 'this.status="parsing"', 'define("worker"', 'define("index"',
    'd={featureIndex:c,iconDependencies:', 'this.collisionBoxArray=new e.ae;', 'collisionBoxArray:this.collisionBoxArray']) {
    const alternate = source.replace(change, 'unexpected');
    assert.equal(adapt(alternate), alternate);
  }
});

// Exercise the actual bootstrap with minimal module factories. No DOM or external traffic.
function boot(coarse, clock = {}) {
  const adjusted = adapt(source);
  const body = adjusted.slice(0, adjusted.indexOf('define("shared"'));
  const stats = { parsers: 0, cleanup: 0, blobs: 0 };
  const context = {
    stats, MessageChannel, Blob, ...clock,
    Worker: class NativeWorker { constructor(url) { this.url = url; } },
    matchMedia: () => ({ matches: coarse }),
    URL: { createObjectURL() { stats.blobs++; return 'blob:worker'; } },
  };
  context.window = context;
  const native = context.Worker;
  runInNewContext(body + `
    define("shared", [], shared => { shared.ready = true; });
    define("worker", [], (shared, budget) => {
      stats.budget = budget;
      if (!shared.ready) throw Error("Missing shared module");
      stats.parsers++;
      return class {
        constructor(scope) {
          this.actor = {remove: () => stats.cleanup++};
          scope.addEventListener('message', e => scope.postMessage(e.data, {transfer: [e.data]}));
        }
      };
    });
    define("index", [], api => {
      let url = "";
      api.setWorkerUrl = u => { url = u; };
      api.open = () => new Worker(url);
    });
    return maplibregl;
  }));`, context);
  assert.equal(context.Worker, native);
  return { api: context.maplibregl, stats };
}

test('mobile channels transfer tile buffers and release the parser on every teardown', async () => {
  const { api, stats } = boot(true);
  for (let i = 0; i < 2; i++) {
    const worker = api.open();
    try {
      const bytes = new Uint8Array([3, 5, 8]);
      const answer = new Promise(resolve => { worker.onmessage = e => resolve(e.data); });
      worker.postMessage(bytes.buffer, { transfer: [bytes.buffer] });
      assert.equal(bytes.byteLength, 0);
      assert.deepEqual([...new Uint8Array(await answer)], [3, 5, 8]);
    } finally {
      worker.terminate();
      worker.terminate();
    }
  }
  assert.deepEqual(stats, { parsers: 1, cleanup: 2, blobs: 0, budget: null });
  api.setWorkerUrl('/custom-worker.js');
  assert.equal(api.open().url, '/custom-worker.js');
});

test('only compact background tiles omit feature hit testing', () => {
  const fragment = adapt(source).split('d={featureIndex:')[1].split(',iconDependencies:')[0];
  const resolve = runInNewContext('(function(huBudget, c) {return ' + fragment + '})');
  const original = { insert() { throw Error('real insert'); } };
  for (const source of ['blocks', 'istanbul']) {
    assert.doesNotThrow(() => resolve.call({source}, () => null, original).insert());
    assert.equal(resolve.call({source}, null, original), original);
  }
  for (const source of ['directory', 'directions', 'line22'])
    assert.equal(resolve.call({source}, () => null, original), original);
});

test('desktop keeps the original dedicated worker', () => {
  const { api, stats } = boot(false);
  assert.equal(api.open().url, 'blob:worker');
  assert.deepEqual(stats, { parsers: 0, cleanup: 0, blobs: 1 });
});

test('the original worker can still be serialized without browser globals', () => {
  const adjusted = adapt(source);
  const start = adjusted.indexOf('define("worker"');
  const end = adjusted.indexOf('define("index"');
  const worker = adjusted.slice(start, end);
  assert.match(worker, /while \(\(pause = huBudget\(\)\)\) yield pause/);
  const factory = runInNewContext(worker, { define: (_id, _deps, init) => init });
  assert.equal(typeof factory, 'function');
  assert.equal(factory.length, 2);
  assert.doesNotThrow(() => runInNewContext('(' + factory.toString() + ')'));
});

test('touch parsers start immediately after idle and share one bounded slice', async () => {
  let now = 0;
  let paint;
  let timer;
  let expire;
  let scheduled = 0;
  const { api, stats } = boot(true, {
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { paint = fn; scheduled++; return 1; },
    cancelAnimationFrame: () => { paint = undefined; },
    setTimeout: (fn, delay) => {
      if (delay === 14) { expire = fn; return 3; }
      assert.equal(delay, 4);
      timer = fn;
      return 2;
    },
    clearTimeout: (id) => {
      if (id === 3) expire = undefined;
      else timer = undefined;
    },
  });
  const a = api.open();
  const b = api.open();
  try {
    assert.equal(stats.budget(), null);
    now = 5 - 0.1;
    assert.equal(stats.budget(), null);
    assert.equal(scheduled, 0);
    now = 5;
    const ready = stats.budget();
    assert.ok(ready);
    assert.equal(expire, undefined);
    now += 20;
    assert.equal(ready, stats.budget());
    assert.equal(scheduled, 1);
    paint();
    await ready;
    assert.equal(timer, undefined);
    assert.equal(stats.budget(), null);
    now += 50;
    const background = stats.budget();
    assert.ok(background);
    timer();
    await background;
    assert.equal(paint, undefined);
    assert.equal(stats.budget(), null);
    now += 300;
    expire();
    assert.equal(stats.budget(), null);
    assert.equal(scheduled, 2);
    now += 5;
    const fresh = stats.budget();
    assert.ok(fresh);
    paint();
    await fresh;
  } finally {
    a.terminate();
    b.terminate();
  }
});

// Two style updates can ask for the same tile before the first slice resumes.
// Run the installed parser on an empty layer to reproduce this without a GPU.
test('a 2D/3D reload cannot detach the suspended parser’s collision buffer', async () => {
  const code = adapt(source);
  const start = code.indexOf('parse(t,s,o,n,a){');
  const end = code.indexOf('}}function r(t,i,s)', start);
  assert.ok(start > 0 && end > start);
  let resume;
  const pause = new Promise(resolve => { resume = resolve; });
  let turns = 0;
  class Empty {}
  const parse = runInNewContext('({' + code.slice(start, end + 1) + '}).parse', {
    huBudget: () => turns++ === 0 ? pause : null,
    i: Empty,
    e: {
      ae: class Box { constructor() { this.buffer = new ArrayBuffer(8); } },
      cL: class Coder { encode() { return 0; } },
      cM: Empty, cN: Empty, bY: () => ({}),
      async _(self, _args, _wrap, generator) {
        const job = generator.call(self);
        let step = job.next();
        while (!step.done) step = job.next(await step.value);
        return step.value;
      },
    },
  });
  const tile = { source: 'blocks', inFlightDependencies: [] };
  const data = { layers: { buildings: { length: 0, version: 2 } } };
  const families = { buildings: [[{ source: 'blocks', isHidden: () => true }]] };
  const style = { familiesBySource: { blocks: families } };
  const initial = parse.call(tile, data, style);
  assert.equal(turns, 1);
  const reload = await parse.call(tile, data, style);
  const second = reload.collisionBoxArray.buffer;
  structuredClone(second, { transfer: [second] });
  assert.equal(second.byteLength, 0);
  resume();
  const first = (await initial).collisionBoxArray.buffer;
  assert.notEqual(first, second);
  assert.equal(first.byteLength, 8);
  assert.equal(structuredClone(first, { transfer: [first] }).byteLength, 8);
});

test('mobile tile arrays grow in smaller steps and serialize only the used bytes', () => {
  const adapted = adapt(source);
  const start = adapted.indexOf('class oo{constructor(){this.isTransferred');
  const end = adapted.indexOf('function ao(', start);
  assert.ok(start > 0 && end > start);
  const body = adapted.slice(start, end);
  for (const [huCompact, legacy] of [[true, false], [true, true], [false, false]]) {
    class LegacyBuffer extends ArrayBuffer {}
    Object.defineProperty(LegacyBuffer.prototype, 'transferToFixedLength', {value: undefined});
    const Model = runInNewContext(`${body}
      class Model extends oo {
        get bytesPerElement() { return 2; }
        _refreshViews() { this.uint8 = new Uint8Array(this.arrayBuffer); }
      }
      Model;`, { huCompact, ArrayBuffer: legacy ? LegacyBuffer : ArrayBuffer, Uint8Array });
    const tile = new Model();
    const immutable = new Model();
    const uploaded = immutable.uint8;
    const detachable = !legacy && huCompact && !!uploaded.buffer.transferToFixedLength;
    immutable.freeBufferAfterUpload();
    assert.equal(uploaded.byteLength, detachable ? 0 : huCompact ? 64 : 256);
    assert.equal(immutable.uint8.byteLength, 0);
    immutable.freeBufferAfterUpload();
    assert.equal(immutable.uint8.byteLength, 0);
    assert.equal(tile.capacity, huCompact ? 32 : 128);
    tile.resize(3);
    tile.uint8.set([13, 21, 34, 55, 89, 144]);
    const old = tile.arrayBuffer;
    tile.resize(45);
    assert.equal(old.byteLength, huCompact && old.transferToFixedLength ? 0 : huCompact ? 64 : 256);
    assert.equal(tile.capacity, huCompact ? 64 : 128);
    tile.resize(3);
    const list = [];
    const encoded = Model.serialize(tile, list);
    assert.equal(list[0].byteLength, 6);
    const decoded = Model.deserialize(structuredClone(encoded, {transfer: list}));
    assert.equal(list[0].byteLength, 0);
    assert.deepEqual([...decoded.uint8], [13, 21, 34, 55, 89, 144]);
  }
});
