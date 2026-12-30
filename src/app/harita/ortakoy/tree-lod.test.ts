import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { treeBatches } from './tree-lod.ts';

function model(detailed: boolean) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0], 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3));
  geometry.setIndex(detailed ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]);
  return geometry;
}

function view() {
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 1000);
  camera.position.set(0, -10, 5);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 0, 5);
  camera.updateMatrixWorld();
  return camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
}

const tree = (x: number, y: number) => ({ x, y, height: 10, radius: 3, color: new THREE.Color(0x90d887) });

test('motion keeps the foreground, simplifies distant crowns and skips only fully offscreen trees', () => {
  const { still, moving, update } = treeBatches(
    [tree(0, 10), tree(0, 90), tree(1000, 10)], model(true), model(false),
  );
  const before = still.instanceMatrix.array.slice();
  assert.equal(still.count, 3);
  assert.equal(moving.geometry.index, null);
  update(view(), 100);
  assert.equal(still.visible, false);
  assert.equal(moving.visible, true);
  assert.equal(moving.geometry.drawRange.count, 6 + 3);
  const positions = moving.geometry.getAttribute('position');
  assert.equal(positions.getY(0), 10);
  assert.equal(positions.getY(4), 90);
  assert.equal(positions.getZ(6), 10);
  assert.deepEqual([...moving.geometry.index!.array.slice(6, 9)], [4, 5, 6]);
  update(null, 100);
  assert.equal(moving.visible, false);
  assert.equal(still.visible, true);
  assert.deepEqual(still.instanceMatrix.array, before);
  update(view(), 200);
  assert.equal(moving.geometry.drawRange.count, 12);
  assert.equal(moving.geometry.getAttribute('position'), positions);
});

test('detail is stable near the distance threshold and resets when movement stops', () => {
  const { moving, update } = treeBatches([tree(0, 90)], model(true), model(false));
  const draw = (width: number) => {
    update(view(), width);
    return moving.geometry.drawRange.count;
  };
  assert.deepEqual([draw(160), draw(145), draw(130), draw(145), draw(160)], [6, 6, 3, 3, 6]);
  assert.equal(draw(130), 3);
  update(null, 0);
  assert.equal(draw(145), 6);
});

test('empty view restores the original trees when a pan is interrupted', () => {
  const { still, moving, update } = treeBatches([tree(900, 0)], model(true), model(false));
  update(view(), 100);
  assert.equal(moving.visible, false);
  assert.equal(still.visible, false);
  update(null, 0);
  assert.equal(still.visible, true);
  assert.equal(still.count, 1);
});
