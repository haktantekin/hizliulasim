import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  BufferAttribute,
  SphereGeometry,
  Vector3,
} from 'three';

// Local model space follows Mercator: east, south, altitude, in metres.
// Batch the stylised landmarks in one unlit mesh, independent of the route data.
export function landmarks() {
  // Avoid temporary boxed arrays for the bridge, mosque and boats.
  let coords = new Float32Array(65536 * 3),
    colors = new Float32Array(coords.length);
  let used = 0;
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const up = v(0, 0, 1);
  const geoBox = new BoxGeometry(1, 1, 1).toNonIndexed();
  function add(geo: BufferGeometry, ink: string, at: Vector3, scale: Vector3, rotation = 0) {
    const pos = geo.getAttribute('position'),
      normal = geo.getAttribute('normal');
    const required = used + pos.count * 3;
    if (required > coords.length) {
      const size = Math.max(required, coords.length * 2);
      const positions = new Float32Array(size),
        shades = new Float32Array(size);
      positions.set(coords);
      shades.set(colors);
      coords = positions;
      colors = shades;
    }
    const unit = new Color(ink),
      p = new Vector3(),
      n = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).multiply(scale).applyAxisAngle(up, rotation).add(at);
      n.fromBufferAttribute(normal, i).applyAxisAngle(up, rotation);
      const f = Math.min(1, 0.74 + n.z * 0.26 - n.x * 0.13 - n.y * 0.1);
      coords[used] = p.x;
      coords[used + 1] = p.y;
      coords[used + 2] = p.z;
      colors[used] = f * unit.r;
      colors[used + 1] = f * unit.g;
      colors[used + 2] = f * unit.b;
      used += 3;
    }
  }
  function box(at: Vector3, x: number, y: number, z: number, ink: string, rotation = 0) {
    add(geoBox, ink, at, v(x, y, z), rotation);
  }
  function rod(a: Vector3, b: Vector3, w: number, ink: string) {
    const d = b.clone().sub(a);
    const g = new CylinderGeometry(w, w, d.length(), 6).toNonIndexed();
    g.rotateX(Math.PI / 2);
    g.rotateY(Math.acos(d.z / d.length()));
    add(g, ink, a.clone().lerp(b, 0.5), v(1, 1, 1), Math.atan2(d.y, d.x));
    g.dispose();
  }
  // Ortaköy Camii. The dome, minarets and surrounding details are illustrations.
  const ivory = '#fff3d6',
    slate = '#607a96',
    blue = '#335876';
  box(v(-296, 220, 6), 30, 17, 12, ivory, 0.88);
  box(v(-282, 237, 9.5), 23, 23, 19, ivory, 0.88);
  box(v(-282, 237, 19), 24, 24, 1.2, '#f6d297', 0.88);
  const dome = new SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)
    .rotateX(Math.PI / 2)
    .toNonIndexed();
  add(dome, '#8faabe', v(-282, 237, 19.5), v(11, 11, 11.6));
  dome.dispose();
  rod(v(-282, 237, 30), v(-282, 237, 35), 0.55, '#fcba4f');
  for (const [x, y] of [
    [-301, 238],
    [-273, 215],
  ]) {
    rod(v(x, y, 0), v(x, y, 36), 2.1, ivory);
    for (const h of [21, 30, 35]) rod(v(x, y, h), v(x, y, h + 1.7), 3.1, '#f8d4a3');
    const cone = new CylinderGeometry(0, 2.3, 11, 10).rotateX(Math.PI / 2).toNonIndexed();
    add(cone, slate, v(x, y, 42), v(1, 1, 1));
    cone.dispose();
    rod(v(x, y, 47), v(x, y, 49), 0.55, '#ffc052');
  }
  for (const side of [1, -1])
    for (const j of [-8, -4, 0, 4, 8]) {
      const p = v(side * 11.55, j, 0)
        .applyAxisAngle(up, 0.88)
        .add(v(-282, 237, 11));
      box(p, 0.32, 2.1, 8, blue, 0.88);
      const q = v(j, side * 11.55, 0)
        .applyAxisAngle(up, 0.88)
        .add(v(-282, 237, 11));
      box(q, 2.1, 0.32, 8, blue, 0.88);
    }
  // Western approach, deck and suspension cables of the Bosphorus bridge.
  const b = (t: number, d: number, h: number) => v(18 + t * 0.619 + d * 0.785, 11 + t * 0.785 - d * 0.619, h);
  const angle = Math.atan2(0.785, 0.619);
  const deck = (a: number, z: number, t: number, h: number) => {
    const g = new BoxGeometry(Math.hypot(t - a, h - z), 34, 4)
      .rotateY(-Math.atan2(h - z, t - a))
      .toNonIndexed();
    add(g, '#a5b4be', b((a + t) / 2, 0, (z + h) / 2), v(1, 1, 1), angle);
    g.dispose();
    for (const d of [-16, 0, 16]) rod(b(a, d, z + 2.3), b(t, d, h + 2.3), 0.65, d ? '#f6f3dd' : '#fee5a0');
  };
  deck(-516, 1, -244, 61);
  deck(-244, 61, 1310, 61);
  for (let t = -444; t < -240; t += 70)
    for (const d of [-11, 11]) rod(b(t, d, 0), b(t, d, ((t + 516) * 60) / 272), 2.1, slate);
  for (let t = -236; t < 1300; t += 15) {
    for (const d of [-10, -5, 5, 10]) box(b(t, d, 63.1), 7, 0.6, 0.25, '#fbfaec', angle);
    if (t % 4 === 0) box(b(t, (t % 7) * 2, 64), 5.4, 2.3, 1.8, t % 3 === 0 ? '#ffb746' : '#f6faf5', angle);
  }
  for (const t of [0, 1056]) {
    for (const d of [-18, 18]) {
      box(b(t, d, 75), 7.1, 7.2, 150, blue, angle);
      box(b(t, d, 150), 7, 7, 1.8, '#fc744e', angle);
    }
    for (const z of [75, 133, 145]) box(b(t, 0, z), 5, 37, 5, slate, angle);
  }
  const height = (t: number) => (t < 0 ? 146 + 0.327 * t : 74 + 72 * ((t - 528) / 528) ** 2);
  for (const d of [-17, 17])
    for (let t = -240; t < 1056; t += 16) {
      rod(b(t, d, height(t)), b(t + 16, d, height(t + 16)), 1.04, '#405979');
      rod(b(t, d, 63), b(t, d, height(t)), 0.37, '#506985');
    }
  // A moored ferry and sailboats, never used as transit observations.
  for (const [x, y, scale] of [
    [-153, 264, 1],
    [-332, 389, 0.52],
    [20, 174, 0.49],
  ]) {
    const point = (t: number, h: number) => v(x + t * 0.85 * scale, y - t * 0.525 * scale, h * scale);
    const boat = (t: number, h: number, w: number, d: number, z: number, ink: string) =>
      box(point(t, h), w * scale, d * scale, z * scale, ink, -0.55);
    boat(0, 1.3, 46, 13, 2, blue);
    boat(1, 2.9, 47, 13, 1.5, '#ff7940');
    boat(-1, 4.4, 44, 12.5, 2, '#fff9e4');
    boat(-2, 6, 34, 10, 2, blue);
    boat(-2, 7.8, 37, 11, 1.6, ivory);
    if (scale === 1) {
      boat(-2, 9, 24, 7, 2.2, blue);
      boat(-2, 10.5, 26, 8, 1.4, ivory);
      for (const u of [-9, -3]) {
        boat(u, 13, 3, 3, 6, '#ff990e');
        boat(u, 16.5, 3, 3, 1.5, blue);
      }
      rod(point(9, 10), point(9, 20), 0.48, slate);
    } else {
      const tri = new BufferGeometry().setFromPoints([point(-10, 8), point(-8, 39), point(20, 8)]);
      tri.computeVertexNormals();
      add(tri, ivory, v(0, 0, 0), v(1, 1, 1));
      tri.dispose();
    }
  }
  geoBox.dispose();
  const merged = new BufferGeometry();
  merged.setAttribute('position', new BufferAttribute(coords.subarray(0, used), 3));
  merged.setAttribute('color', new BufferAttribute(colors.subarray(0, used), 3));
  return merged;
}
