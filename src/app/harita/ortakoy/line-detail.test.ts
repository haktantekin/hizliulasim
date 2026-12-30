import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterPaint, arrivalGate, waitForStillFrame } from './line-detail.ts';

test('a cancelled or superseded arrival releases waiters without scheduling details', async () => {
  for (const early of [false, true]) {
    const controller = new AbortController();
    if (early) controller.abort();
    const gate = arrivalGate(controller.signal);
    let built = false;
    const work = gate.ready.then(() => {
      if (!controller.signal.aborted) built = true;
    });
    controller.abort();
    await work;
    gate.arrive();
    assert.equal(built, false);
  }
});

test('roofs wait for arrival and the subsequent paint, pending work is cancellable', async () => {
  const queued = new Map<number, FrameRequestCallback>();
  const oldRequest = globalThis.requestAnimationFrame;
  const oldCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = cb => {
    queued.set(1, cb);
    return 1;
  };
  globalThis.cancelAnimationFrame = id => { queued.delete(id); };
  try {
    const controller = new AbortController();
    const gate = arrivalGate(controller.signal);
    let complete = false;
    const work = gate.ready.then(() => afterPaint(controller.signal)).then(() => { complete = true; });
    await Promise.resolve();
    assert.equal(queued.size, 0);
    gate.arrive();
    await Promise.resolve();
    assert.equal(queued.size, 1);
    queued.get(1)!(0);
    assert.equal(complete, false);
    await work;
    assert.equal(complete, true);
    const trees = afterPaint(controller.signal);
    controller.abort();
    await trees;
    assert.equal(queued.size, 0);
    await afterPaint(controller.signal);
  } finally {
    if (oldRequest) globalThis.requestAnimationFrame = oldRequest;
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    if (oldCancel) globalThis.cancelAnimationFrame = oldCancel;
    else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  }
});

test('stop responses wait for camera paint, skip idle views and release on the next stop', async () => {
  const oldRequest = globalThis.requestAnimationFrame;
  const oldCancel = globalThis.cancelAnimationFrame;
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  globalThis.requestAnimationFrame = (cb) => { frames.set(++id, cb); return id; };
  globalThis.cancelAnimationFrame = (n) => { frames.delete(n); };
  function paint() {
    const queued = [...frames.values()];
    frames.clear();
    for (const cb of queued) cb(0);
  }
  try {
    const stop = new AbortController();
    assert.equal(waitForStillFrame(stop.signal, () => false), undefined);
    let moving = true, ready = false;
    const waiting = waitForStillFrame(stop.signal, () => moving)!.then(() => { ready = true; });
    paint();
    await Promise.resolve();
    assert.equal(ready, false);
    assert.equal(frames.size, 1);
    moving = false;
    paint();
    assert.equal(ready, false);
    await waiting;
    assert.equal(ready, true);
    const abandoned = waitForStillFrame(stop.signal, () => true);
    stop.abort();
    await abandoned;
    assert.equal(frames.size, 0);
    assert.equal(waitForStillFrame(stop.signal, () => true), undefined);
  } finally {
    if (oldRequest) globalThis.requestAnimationFrame = oldRequest;
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    if (oldCancel) globalThis.cancelAnimationFrame = oldCancel;
    else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  }
});

test('camera wait also ends when the browser suspends frame callbacks', async () => {
  const oldRequest = globalThis.requestAnimationFrame;
  const oldCancel = globalThis.cancelAnimationFrame;
  let released = false;
  globalThis.requestAnimationFrame = () => 123;
  globalThis.cancelAnimationFrame = (n) => { released = n === 123; };
  try {
    await waitForStillFrame(new AbortController().signal, () => true);
    assert.ok(released);
  } finally {
    if (oldRequest) globalThis.requestAnimationFrame = oldRequest;
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    if (oldCancel) globalThis.cancelAnimationFrame = oldCancel;
    else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  }
});
