import { circle, tree, treeModels, leafColors } from './tree-shapes';
import { windowBay } from './windows';
import * as THREE from 'three';
import neighbourhood from './neighbourhood.json';
import { detailRadius } from './istanbul';
import { treeBatches } from './tree-lod';

type Footprint = [number, number, boolean, number[][]];

const palette = (hex: number[]) => hex.map((value) => new THREE.Color(value));
const plaster = palette([0xfff4db, 0xf6e6c0, 0xffefe6, 0xf5fbf7, 0xffe3ad, 0xfde6cf, 0xd6e6e7, 0xf5f1df]);
const tile = palette([0xee8b63, 0xed936e, 0xdf7650, 0xe87958, 0xed9c6f, 0xce7761, 0x9bb4c0, 0xe68857]);
const foliage = palette(leafColors);

// Geometry is already in local metres, with south along +Y and altitude along +Z.
// Write the final GPU attributes directly. Growing regular JS arrays and then
// converting them to Float32 would keep both copies alive when returning here.
class Batch {
  private readonly positions: Float32Array;
  private readonly colors?: Float32Array;
  private readonly uv?: Float32Array;
  private readonly indices: Uint16Array | Uint32Array;
  private vertices = 0;
  private used = 0;

  constructor(maxVertices: number, maxIndices: number, shaded = false) {
    this.positions = new Float32Array(maxVertices * 3);
    if (!shaded) {
      this.colors = new Float32Array(maxVertices * 3);
      this.uv = new Float32Array(maxVertices * 2);
    }
    this.indices = maxVertices < 65536 ? new Uint16Array(maxIndices) : new Uint32Array(maxIndices);
  }

  vertex(x: number, y: number, z: number, color?: THREE.Color, light = 1, u = 0, v = 0) {
    const index = this.vertices++;
    const off = index * 3;
    if (off >= this.positions.length) throw new RangeError('Geometry vertex budget exceeded');
    this.positions[off] = x;
    this.positions[off + 1] = y;
    this.positions[off + 2] = z;
    if (color && this.colors && this.uv) {
      this.colors[off] = color.r * light;
      this.colors[off + 1] = color.g * light;
      this.colors[off + 2] = color.b * light;
      this.uv[index * 2] = u;
      this.uv[index * 2 + 1] = v;
    }
    return index;
  }

  triangle(a: number, b: number, c: number) {
    if (this.used + 3 > this.indices.length) throw new RangeError('Geometry index budget exceeded');
    this.indices[this.used++] = a;
    this.indices[this.used++] = b;
    this.indices[this.used++] = c;
  }

  quad(a: number, b: number, c: number, d: number) {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions.subarray(0, this.vertices * 3), 3),
    );
    if (this.colors && this.uv) {
      geometry.setAttribute(
        'color',
        new THREE.BufferAttribute(this.colors.subarray(0, this.vertices * 3), 3),
      );
      geometry.setAttribute('uv', new THREE.BufferAttribute(this.uv.subarray(0, this.vertices * 2), 2));
    }
    geometry.setIndex(new THREE.BufferAttribute(this.indices.subarray(0, this.used), 1));
    return geometry;
  }
}

function addHouse(houses: Batch, shade: Batch, [seed, known, mosque, polygon]: Footprint) {
  if (mosque) return;
  const points = polygon.map(([x, y]) => new THREE.Vector2(x, y));
  const area = THREE.ShapeUtils.area(points);
  if (Math.abs(area) < 5) return;
  if (area < 0) points.reverse();

  const h = Math.max(4, known || (Math.abs(area) < 45 ? 5 : 8 + (seed % 5) * 2));
  const floors = Math.max(1, Math.round(h / 3.3));
  const wall = plaster[(seed + Math.abs(Math.round(points[0].x))) % plaster.length];
  const roof = tile[seed % tile.length];
  const shadow = points.map((p) => shade.vertex(p.x + h * 0.29, p.y + h * 0.17, 0.06));
  const faces = THREE.ShapeUtils.triangulateShape(points, []);
  for (const [a, b, c] of faces) shade.triangle(shadow[a], shadow[b], shadow[c]);

  let longest = 0;
  let convex = true;
  const count = points.length;
  const edges = points.map((p, i) => points[(i + 1) % count].clone().sub(p));
  for (let i = 0; i < count; i++) {
    const p = points[i],
      q = points[(i + 1) % count],
      edge = edges[i];
    if (edge.lengthSq() > edges[longest].lengthSq()) longest = i;
    if (edge.cross(edges[(i + 1) % count]) < 0) convex = false;
    const width = edge.length();
    if (!width) continue;
    const bays = width < 2.4 ? 0 : Math.round(width / 4);
    const sun = (0.8 * edge.x - 0.6 * edge.y) / width;
    const light = 0.79 + 0.21 * sun;
    houses.quad(
      houses.vertex(p.x, p.y, 0, wall, light * 0.86),
      houses.vertex(q.x, q.y, 0, wall, light * 0.86, bays),
      houses.vertex(q.x, q.y, h, wall, light, bays, floors),
      houses.vertex(p.x, p.y, h, wall, light, 0, floors),
    );
  }

  // Keep concave roofs flush with the original footprint. A ridge outside an
  // L-shaped building would otherwise cover its courtyard or a public road.
  if (!convex || Math.abs(area) < 25) {
    const top = points.map((p) => houses.vertex(p.x, p.y, h, roof));
    for (const [a, b, c] of faces) houses.triangle(top[a], top[b], top[c]);
    return;
  }
  const axis = edges[longest].clone().normalize();
  const center = points.reduce((v, p) => v.add(p), new THREE.Vector2()).divideScalar(count);
  const ridge = axis.multiplyScalar(edges[longest].length() * 0.22);
  const rise = Math.min(4.5, Math.sqrt(Math.abs(area)) * 0.19);
  const ends = points.map((p) =>
    center.clone().addScaledVector(ridge, p.dot(axis) >= center.dot(axis) ? 1 : -1),
  );
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const p = points[i],
      q = points[j],
      a = ends[i],
      b = ends[j];
    const sun = (0.58 * edges[i].x - 0.8 * edges[i].y) / (edges[i].length() || 1);
    const light = 0.9 + 0.33 * sun;
    const left = houses.vertex(p.x, p.y, h, roof, light);
    const right = houses.vertex(q.x, q.y, h, roof, light);
    const peak = houses.vertex(a.x, a.y, h + rise, roof, light * 1.08);
    if (a.equals(b)) houses.triangle(left, right, peak);
    else houses.quad(left, right, houses.vertex(b.x, b.y, h + rise, roof, light * 1.08), peak);
  }
}

function trees(shade: Batch, trees: typeof neighbourhood.trees) {
  const { detailed, simple } = treeModels<THREE.BufferGeometry, THREE.Color>(Batch, hex => new THREE.Color(hex));
  const instances = trees.map(([x, y, seed]) => {
    const instance = tree(x, y, seed, foliage);
    const { radius: r, height: h } = instance;
    const base = circle.map(([u, v]) => shade.vertex(x + u * r + h * 0.19, y + v * r + h * 0.12, 0.06));
    for (let k = 2; k < base.length; k++) shade.triangle(base[0], base[k - 1], base[k]);
    return instance;
  });
  return treeBatches(instances, detailed, simple);
}

// Fixed-capacity GPU streams. Reuse both models and the shadow topology when
// crossing a district border, updating only the active prefix of each stream.
export function buildGrove(capacity: number) {
  const { detailed, simple } = treeModels<THREE.BufferGeometry, THREE.Color>(Batch, hex => new THREE.Color(hex));
  const batch = treeBatches([], detailed, simple, capacity);
  const vertices = new THREE.BufferAttribute(new Float32Array(18 * capacity), 3);
  const indices = new Uint16Array(capacity * 12);
  for (let i = 0; i < capacity; i++) {
    const a = i * 6;
    for (let k = 0; k < 4; k++) {
      const offset = i * 12 + k * 3;
      indices[offset] = a;
      indices[offset + 1] = a + k + 1;
      indices[offset + 2] = a + k + 2;
    }
  }
  const shadows = new THREE.BufferGeometry();
  shadows.setAttribute('position', vertices);
  shadows.setIndex(new THREE.BufferAttribute(indices, 1));
  function refill(data: number[][]) {
    const instances = data.map(([x, y, seed]) => tree(x, y, seed, foliage));
    batch.refill(instances);
    let pos = 0;
    for (const { x, y, radius, height } of instances) {
      for (const [u, v] of circle) {
        vertices.array[pos++] = x + u * radius + height * 0.19;
        vertices.array[pos++] = y + v * radius + height * 0.12;
        vertices.array[pos++] = 0.06;
      }
    }
    vertices.clearUpdateRanges();
    vertices.addUpdateRange(0, pos);
    vertices.needsUpdate = true;
    shadows.setDrawRange(0, instances.length * 12);
  }
  return { shadows, still: batch.still, moving: batch.moving, updateTrees: batch.update, refill };
}

export function buildVillage(compact = false, clip = false) {
  const footprints = (neighbourhood.buildings as Footprint[]).filter(
    (row) => !clip || row[3].some(([x, y]) => Math.hypot(x, y) <= detailRadius),
  );
  const canopyData = compact
    ? neighbourhood.trees.filter(([, , seed]) => seed % 3 === 0)
    : neighbourhood.trees;
  const edges = footprints.reduce((n, row) => n + row[3].length, 0);
  // Each edge contributes one wall and at most one roof quad. The shadow
  // needs one vertex per corner and a six-sided footprint per tree.
  const houses = new Batch(edges * 8, edges * 12);
  const shadowVertices = edges + circle.length * canopyData.length;
  const shade = new Batch(shadowVertices, shadowVertices * 3, true);
  for (const footprint of footprints) addHouse(houses, shade, footprint);
  const { still, moving, update } = trees(shade, canopyData);
  return {
    blocks: houses.geometry(),
    shadows: shade.geometry(),
    texture: windowBay(),
    still,
    moving,
    updateTrees: update,
  };
}
