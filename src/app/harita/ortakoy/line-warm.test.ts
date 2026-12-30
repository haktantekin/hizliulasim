import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { stopWarmup } from './line-warm.ts';

const cell = (n: number, blocks = false) => ({
  x: n, y: 0, z: blocks ? 16 : 15, blocks, key: (blocks ? 'b' : 'r') + n,
});

test('overlapping stop footprints share reads, roads first and limited to 4 + 6 cells', async () => {
  const calls: string[] = [];
  const worker = stopWarmup(async (c) => { calls.push(c.key); return undefined; });
  worker.prime(Array.from({ length: 8 }, (_, i) => [cell(i, true), cell(i), cell(i)]).flat());
  assert.deepEqual(calls, ['r0', 'r1', 'r2', 'r3']);
  await setImmediate();
  assert.deepEqual(calls.slice(4), ['b0', 'b1', 'b2', 'b3', 'b4', 'b5']);
});

test('closing the list preserves the selected request but cancels the other tiles', async () => {
  const signals: AbortSignal[] = [];
  let resolve!: (value: ArrayBuffer) => void;
  const data = new Promise<ArrayBuffer>((done) => { resolve = done; });
  const worker = stopWarmup(async (_, signal) => { signals.push(signal); return data; });
  const close = worker.prime([cell(1), cell(2), cell(3, true)]);
  const selected = worker.demand(cell(1), new AbortController().signal);
  close();
  assert.deepEqual(signals.map(s => s.aborted), [false, true]);
  const packet = new ArrayBuffer(10);
  resolve(packet);
  assert.equal(await selected, packet);
  await setImmediate();
  assert.equal(signals.length, 2);
});

test('the next selection aborts the adopted request, no stale retry', async () => {
  const current = new AbortController();
  let calls = 0;
  const worker = stopWarmup((_, signal) => new Promise((_, reject) => {
    calls++;
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  worker.prime([cell(1)]);
  const result = worker.demand(cell(1), current.signal);
  current.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('failed prefetch is retried by the actual selection', async () => {
  let calls = 0;
  const worker = stopWarmup(async () => {
    if (++calls === 1) throw Error('offline');
    return new ArrayBuffer(4);
  });
  worker.prime([cell(0)]);
  assert.equal((await worker.demand(cell(0), new AbortController().signal))?.byteLength, 4);
  assert.equal(calls, 2);
});
