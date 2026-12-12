import assert from 'node:assert/strict';
import test from 'node:test';
import { supportsTransitWebGL } from './webgl.ts';

test('avoids the WebGL bundle if browser capabilities are missing or restricted', () => {
  assert.equal(supportsTransitWebGL(() => ({ getContext: () => null }) as unknown as HTMLCanvasElement), false);
  assert.equal(supportsTransitWebGL(() => { throw new Error('blocked'); }), false);
});
test('checks the renderer requirements and releases the probe context', () => {
  let released = false;
  const create = () => ({
    getContext(kind: string, options: { failIfMajorPerformanceCaveat: boolean }) {
      assert.equal(kind, 'webgl2');
      assert.equal(options.failIfMajorPerformanceCaveat, true);
      return { getExtension: () => ({ loseContext() { released = true; } }) };
    },
  }) as unknown as HTMLCanvasElement;
  assert.ok(supportsTransitWebGL(create));
  assert.ok(released);
});
