import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { districtPainter } from './district-painter.ts';
import { treeBatches } from './tree-lod.ts';

// Track WebGL ownership independently of Android's asynchronous memory accounting.
function recorder() {
  const live = new Set<object>();
  const sections: number[][] = [];
  let uploads = 0;
  let sampler: object | null = null;
  let streams = 0;
  const gl = new Proxy({
    getProgramParameter: () => true,
    bindTexture: (_target: number, texture: object | null) => { sampler = texture; },
    drawElementsInstanced: () => assert.ok(sampler, 'tree shader needs a bound texture'),
    bufferData: () => uploads++,
    bufferSubData: () => streams++,
    drawArrays: (_mode: number, offset: number, length: number) => sections.push([offset, length]),
  }, {
    get(target, key: string) {
      if (key in target) return Reflect.get(target, key);
      if (key.startsWith('create')) return () => {
        const handle = {};
        live.add(handle);
        return handle;
      };
      if (key.startsWith('delete')) return (obj: object) => assert.ok(live.delete(obj));
      return () => {};
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, live, sections, uploads: () => uploads, streams: () => streams };
}

function triangle() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(9).fill(1), 3));
  g.setIndex([0, 1, 2]);
  return g;
}

test('static meshes survive camera changes without retaining vertex arrays or uploading twice', () => {
  const trace = recorder();
  const painter = districtPainter(trace.gl);
  const trees = treeBatches(
    [{ x: 0, y: 0, height: 1, radius: 0.5, color: new THREE.Color(0x90d887) }],
    triangle(),
    triangle(),
  );
  const village = {
    blocks: triangle(),
    shadows: triangle(),
    still: trees.still,
    moving: trees.moving,
    updateTrees: trees.update,
    texture: { width: 1, height: 1, data: new Uint8Array(4).fill(255) },
  };
  const points = new THREE.BufferGeometry();
  // Three batches. The first and last are visible, the middle one is out of frame.
  const coords = new Float32Array((2 * 768 + 3) * 3);
  for (let i = 768; i < 1536; i++) coords[i * 3] = 10;
  points.setAttribute('position', new THREE.BufferAttribute(coords, 3));
  const camera = new THREE.Matrix4();
  painter.render(camera, village, points);
  const first = trace.uploads();
  assert.deepEqual(trace.sections, [[0, 768], [1536, 3]]);
  for (const g of [points, village.shadows, village.blocks]) {
    assert.deepEqual(g.attributes, {});
    assert.equal(g.index, null);
  }
  painter.render(new THREE.Matrix4().makeTranslation(-10, 0, 0), village, points);
  assert.deepEqual(trace.sections.at(-1), [768, 768]);
  assert.equal(trace.uploads(), first);

  trees.update(camera, 400);
  painter.render(camera, village, points);
  const second = trace.uploads();
  assert.equal(second, first + 3);
  trees.update(camera, 400);
  painter.render(camera, village, points);
  assert.equal(trace.uploads(), second);
  assert.equal(trace.streams(), 6);
  trees.update(null, 400);
  painter.render(camera, village, points);
  assert.equal(trace.uploads(), second);
  assert.equal(trace.streams(), 6);
  painter.dispose();
  assert.equal(trace.live.size, 0);
});

test('standalone grove shares its fallback texture and releases GL resources on removal', () => {
  const trace = recorder();
  const painter = districtPainter(trace.gl);
  const trees = treeBatches(
    [{ x: 0, y: 0, height: 1, radius: 0.5, color: new THREE.Color(0x90d887) }],
    triangle(),
    triangle(),
  );
  const grove = {
    shadows: triangle(),
    still: trees.still,
    moving: trees.moving,
    updateTrees: trees.update,
  };
  const camera = new THREE.Matrix4();
  painter.render(camera, grove);
  const first = trace.uploads();
  painter.render(camera, grove);
  assert.equal(trace.uploads(), first);
  painter.dispose();
  assert.equal(trace.live.size, 0);
});
