import test from 'node:test';
import assert from 'node:assert/strict';
import { leafColors, tree, treeModels } from './tree-shapes.ts';

class Audit {
  vertices = 0;
  triangles = 0;
  vertex() { return this.vertices++; }
  triangle(...ids: number[]) {
    for (const id of ids) assert.ok(id >= 0 && id < this.vertices);
    this.triangles++;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }
  geometry() { return [this.vertices, this.triangles]; }
}

test('street and landmark renderers share both crown meshes and the crossed trunk', () => {
  const meshes = treeModels(Audit, n => n);
  assert.deepEqual(meshes.detailed, [27, 34]);
  assert.deepEqual(meshes.simple, [14, 12]);
  assert.deepEqual(tree(32, 44, 8, leafColors), {
    x: 32, y: 44, color: leafColors[3], radius: 2, height: 14,
  });
});
