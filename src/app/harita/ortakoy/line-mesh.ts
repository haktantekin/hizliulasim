import { VectorTile, classifyRings, type VectorTileFeature } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import earcut from 'earcut';
import { leafColors, tree, treeModels } from './tree-shapes.ts';
import type { Cell } from './line-camera';

// Interleaved, camera-independent coordinates in metres relative to the
// tile origin. 16 bytes per vertex, shared scratch memory for all uploads.
export const stride = 16;
export type Label = { name: string; x: number; y: number; angle: number; length: number };
export class Batch {
  size = 0;
  private data = new ArrayBuffer(128 * 1024);
  private xy = new Float32Array(this.data);
  private zu = new Int16Array(this.data);
  private rgba = new Uint8Array(this.data);
  view() {
    return this.rgba.subarray(0, this.size * stride);
  }
  point(x: number, y: number, z: number, color: number, wall = -1) {
    const i = this.size * stride;
    if (i >= this.data.byteLength) {
      if (i >= 8 * 1024 * 1024) throw Error('Map tile exceeds vertex budget');
      const next = new Uint8Array(i * 2);
      next.set(this.rgba);
      this.data = next.buffer;
      this.xy = new Float32Array(this.data);
      this.zu = new Int16Array(this.data);
      this.rgba = next;
    }
    this.xy[i / 4] = x;
    this.xy[i / 4 + 1] = y;
    this.zu[i / 2 + 4] = z * 16;
    this.zu[i / 2 + 5] = wall < 0 ? -1 : Math.min(32767, wall * 16);
    this.rgba[i + 12] = color >> 16;
    this.rgba[i + 13] = color >> 8;
    this.rgba[i + 14] = color;
    this.size++;
  }
}

const roofs = [0xdb7753, 0xea9871, 0xdda88a, 0xcc7158, 0x9aafbb, 0xeb895f];
const land: Record<string, number> = {
  forest: 0xabd699,
  wood: 0xabd699,
  nature_reserve: 0xabd699,
  hospital: 0xffd4c9,
  school: 0xf5dec6,
  university: 0xf5dec6,
  industrial: 0xdedad6,
  pedestrian: 0xf6e2c6,
  pier: 0xd4ab89,
};
const roads: Record<string, [number, number]> = {
  rail: [1.6, 0xa3898c],
  ferry: [1.6, 0x208c9e],
  path: [3, 0xfff9f3],
  minor_road: [7, 0xfffdf8],
  major_road: [12, 0xfffefa],
  highway: [17, 0xffe1a8],
};

function polygon(batch: Batch, feature: VectorTileFeature, scale: number, color: number, height: number) {
  const coords: number[] = [],
    holes: number[] = [];
  for (const polygon of classifyRings(feature.loadGeometry())) {
    coords.length = 0;
    holes.length = 0;
    for (const ring of polygon) {
      if (ring.length < 4) continue;
      if (coords.length) holes.push(coords.length / 2);
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1],
          b = ring[i];
        const x = a.x * scale,
          y = a.y * scale;
        coords.push(x, y);
        if (!height) continue;
        const u = b.x * scale,
          v = b.y * scale,
          d = Math.hypot(u - x, v - y);
        const shade = (u - x) * 0.35 + (v - y) > 0 ? 0xf8e5ce : 0xe5cfb9;
        batch.point(x, y, 0, shade, 0);
        batch.point(u, v, 0, shade, d);
        batch.point(x, y, height, shade, 0);
        batch.point(u, v, 0, shade, d);
        batch.point(u, v, height, shade, d);
        batch.point(x, y, height, shade, 0);
      }
    }
    const indices = earcut(coords, holes);
    for (const i of indices) batch.point(coords[i * 2], coords[2 * i + 1], height, color);
  }
}

function strip(batch: Batch, x: number, y: number, u: number, v: number, half: number, color: number) {
  const length = Math.hypot(u - x, v - y);
  if (length === 0) return;
  const dx = ((u - x) * half) / length,
    dy = ((v - y) * half) / length;
  const a = x - dx * 0.18,
    b = y - dy * 0.18,
    c = u + dx * 0.18,
    d = v + dy * 0.18;
  batch.point(a + dy, b - dx, 0, color);
  batch.point(a - dy, b + dx, 0, color);
  batch.point(c + dy, d - dx, 0, color);
  batch.point(c + dy, d - dx, 0, color);
  batch.point(a - dy, b + dx, 0, color);
  batch.point(c - dy, d + dx, 0, color);
}

export function tileMesh(batch: Batch, cell: Cell, data: ArrayBuffer, span: number) {
  batch.size = 0;
  const { layers } = new VectorTile(new Pbf(new Uint8Array(data)));
  const labels: Label[] = [];
  if (cell.blocks) {
    const layer = layers.buildings;
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer.feature(i);
      if (f.type !== 3 || f.properties.kind !== 'building') continue;
      const index = (f.id ?? 0) % 6;
      polygon(
        batch,
        f,
        span / f.extent,
        roofs[index],
        Math.min(120, Math.max(3, Number(f.properties.height) || 7 + index * 2)),
      );
    }
    return labels;
  }
  // Tile backdrops are opaque. The overzoomed overview stays behind them
  // until each street tile has reached the GPU.
  const paper = 0xf8ead7;
  batch.point(0, 0, 0, paper);
  batch.point(span, 0, 0, paper);
  batch.point(0, span, 0, paper);
  batch.point(0, span, 0, paper);
  batch.point(span, 0, 0, paper);
  batch.point(span, span, 0, paper);
  for (const name of ['landuse', 'water', 'roads']) {
    const layer = layers[name];
    if (!layer) continue;
    const scale = span / layer.extent;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        kind = String(f.properties.kind);
      if (f.type === 3) {
        polygon(batch, f, scale, name === 'water' ? 0x57cdca : (land[kind] ?? 0xc8e5a6), 0);
        continue;
      }
      const ink = name === 'water' ? [2, 0x57cdca] : roads[kind];
      if (!ink || f.type !== 2) continue;
      const half = Math.max(span / 1700, ink[0] * 0.45);
      const edge = ink[0] >= 3 && !f.properties.is_tunnel;
      const title = f.properties.name;
      for (const path of f.loadGeometry()) {
        let length = 0,
          x = 0,
          y = 0,
          angle = 0;
        for (let pass = edge ? 0 : 1; pass < 2; pass++) {
          for (let k = 1; k < path.length; k++) {
            const a = path[k - 1],
              b = path[k];
            const dx = b.x - a.x,
              dy = b.y - a.y,
              d = scale * Math.hypot(dx, dy);
            if (d > length) {
              length = d;
              x = scale * (a.x + b.x) * 0.5;
              y = scale * (a.y + b.y) * 0.5;
              angle = Math.atan2(dy, dx);
            }
            strip(
              batch,
              a.x * scale,
              a.y * scale,
              b.x * scale,
              b.y * scale,
              pass ? half : half + 0.9,
              pass ? ink[1] : 0xddcdbb,
            );
          }
        }
        if (typeof title === 'string' && title && length > 16 && edge && kind !== 'path')
          labels.push({ name: title, x, y, angle, length });
      }
    }
  }
  return labels;
}

// Expand the same tree models as the city layer once per settled view.
type V = [number, number, number, number, number];
class TreeShape {
  points: V[] = [];
  vertices: V[] = [];
  vertex(x: number, y: number, z: number, color: number, l = 1) {
    return this.points.push([x, y, z, color, l]) - 1;
  }
  triangle(a: number, b: number, c: number) {
    this.vertices.push(this.points[a], this.points[b], this.points[c]);
  }
  quad(a: number, b: number, c: number, d: number) {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }
  geometry() {
    return this.vertices;
  }
}
const shapes = treeModels<V[], number>(TreeShape, (c) => c);
// Each seed has fixed dimensions and shading. Bake the sixteen variants
// once instead of allocating vertex iterators for every visible tree.
function templates(model: V[]) {
  return Array.from({ length: 16 }, (_, seed) => {
    const { radius, height, color } = tree(0, 0, seed, leafColors);
    const data = new Float32Array(model.length * 4);
    for (let i = 0; i < model.length; i++) {
      const [u, v, z, tint, l] = model[i];
      const rgb = tint === 0xffffff ? color : tint;
      const light = Math.sqrt(l);
      data[i * 4] = u * radius;
      data[i * 4 + 1] = v * radius;
      data[i * 4 + 2] = z * height;
      data[i * 4 + 3] =
        (((rgb >> 16) * light) << 16) | ((((rgb >> 8) & 255) * light) << 8) | (((rgb & 255) * light) | 0);
    }
    return data;
  });
}
const detailedTrees = templates(shapes.detailed);
const distantTrees = templates(shapes.simple);
export function treeMesh(batch: Batch, points: number[][]) {
  batch.size = 0;
  for (let j = 0; j < points.length; j++) {
    const p = points[j],
      x = p[0],
      y = p[1];
    const model = (points.length > 400 && x * x + y * y > 40000 ? distantTrees : detailedTrees)[p[2] & 15];
    for (let i = 0; i < model.length; i += 4)
      batch.point(x + model[i], y + model[i + 1], model[i + 2], model[i + 3]);
  }
}
