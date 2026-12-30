import * as THREE from 'three';

type Tree = { x: number; y: number; radius: number; height: number; color: THREE.Color };

function template(g: THREE.BufferGeometry) {
  return {
    xyz: g.getAttribute('position').array,
    rgb: g.getAttribute('color').array,
    indices: g.index!.array,
  };
}

// Only allocate the motion buffers on the first pan, tilt or zoom. Their maximum
// size is the whole grove at full detail. Subsequent frames reuse the same arrays.
function motionBuffers(geometry: THREE.BufferGeometry, capacity: number, high: ReturnType<typeof template>) {
  const vertices = (capacity * high.xyz.length) / 3;
  const positions = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3);
  const colors = new THREE.BufferAttribute(new Uint8Array(vertices * 3), 3, true);
  const Index = vertices < 65536 ? Uint16Array : Uint32Array;
  const index = new THREE.BufferAttribute(new Index(capacity * high.indices.length), 1);
  geometry.setAttribute('position', positions.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', colors.setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index.setUsage(THREE.DynamicDrawUsage));
  return { positions, colors, index };
}

// Keep the original instances for still frames. During camera moves, group all
// visible crowns and trunks into a single draw, even on software WebGL drivers.
export function treeBatches(
  trees: Tree[],
  detailed: THREE.BufferGeometry,
  simple: THREE.BufferGeometry,
  capacity = trees.length,
) {
  const material = () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // Only the fixed Ortaköy model needs an additional instanced still mesh.
  // The city layer starts empty and draws its culled batch even at rest.
  const still = new THREE.InstancedMesh(detailed, material(), trees.length);
  const transform = new THREE.Matrix4();
  trees.forEach(({ x, y, radius, height, color }, i) => {
    still.setMatrixAt(i, transform.makeScale(radius, radius, height).setPosition(x, y, 0));
    still.setColorAt(i, color);
  });
  const high = template(detailed);
  const low = template(simple);
  const geometry = new THREE.BufferGeometry();
  const moving = new THREE.Mesh(geometry, material());
  moving.frustumCulled = false;
  moving.visible = false;
  let buffers: ReturnType<typeof motionBuffers> | undefined;
  const frustum = new THREE.Frustum();
  const bounds = new THREE.Sphere();
  const simplified = new Uint8Array(capacity);
  function refill(next: Tree[]) {
    if (next.length > capacity) throw new RangeError('Tree budget exceeded');
    trees = next;
    simplified.fill(0);
  }

  function upload(attribute: THREE.BufferAttribute, length: number) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, length);
    attribute.needsUpdate = true;
  }

  function update(projection: THREE.Matrix4 | null, width: number, fullDetail = false) {
    if (!projection) {
      if (!still.visible) simplified.fill(0);
      still.visible = true;
      moving.visible = false;
      return;
    }
    buffers ??= motionBuffers(geometry, capacity, high);
    const { positions, colors, index } = buffers;
    frustum.setFromProjectionMatrix(projection);
    // MapLibre's projection includes local metres. Perspective divides by
    // clip-space W, so equal-sized trees farther from the camera look smaller.
    const p = projection.elements;
    const scale = Math.hypot(p[0], p[4]) * width * 0.5;
    let offset = 0;
    let count = 0;
    for (let i = 0; i < trees.length; i++) {
      const { x, y, radius, height, color } = trees[i];
      bounds.center.set(x, y, height * 0.5);
      bounds.radius = radius + height * 0.5;
      if (!frustum.intersectsSphere(bounds)) continue;
      const depth = p[3] * x + p[7] * y + p[11] * height * 0.5 + p[15];
      // Hysteresis in CSS pixels per metre avoids flicker near the switch point.
      simplified[i] = !fullDetail && scale < depth * (simplified[i] ? 0.78 : 0.68) ? 1 : 0;
      const { xyz, rgb, indices } = simplified[i] ? low : high;
      const start = offset / 3;
      for (let j = 0; j < xyz.length; j += 3) {
        positions.array[offset] = x + xyz[j] * radius;
        positions.array[offset + 1] = y + xyz[j + 1] * radius;
        positions.array[offset + 2] = xyz[j + 2] * height;
        colors.array[offset] = Math.round(255 * color.r * rgb[j]);
        colors.array[offset + 1] = Math.round(255 * color.g * rgb[j + 1]);
        colors.array[offset + 2] = Math.round(255 * color.b * rgb[j + 2]);
        offset += 3;
      }
      for (let j = 0; j < indices.length; j++) index.array[count++] = start + indices[j];
    }
    still.visible = false;
    moving.visible = count > 0;
    geometry.setDrawRange(0, count);
    if (!count) return;
    upload(positions, offset);
    upload(colors, offset);
    upload(index, count);
  }

  return { still, moving, update, refill };
}
