export const leafColors = [0x90d887, 0xbadd82, 0xc3e792, 0x90d9a9, 0xc9e47e];

export const circle = Array.from({ length: 6 }, (_, i) => {
  const angle = (i * 2 * Math.PI) / 6;
  return [Math.cos(angle), Math.sin(angle)];
});

// Keep one mesh definition for the illustrated district and the mobile planner.
type Mesh<T, C> = {
  vertex(x: number, y: number, z: number, tint: C, light?: number): number;
  quad(a: number, b: number, c: number, d: number): void;
  triangle(a: number, b: number, c: number): void;
  geometry(): T;
};

export function treeModels<T, C>(Batch: new (vertices: number, indices: number) => Mesh<T, C>, color: (hex: number) => C) {
  const model = new Batch(8 + circle.length * 3 + 1, 12 + circle.length * 15);
  const distant = new Batch(8 + 6, 12 + 24);
  const bark = color(0xe2936a);
  const green = color(0xffffff);
  // Crossed trunk planes and a shared crown keep each instance at 34 triangles.
  for (const [x, y] of [
    [0.13, 0],
    [0, 0.13],
  ]) {
    for (const shape of [model, distant]) {
      shape.quad(
        shape.vertex(-x, -y, 0, bark),
        shape.vertex(x, y, 0, bark),
        shape.vertex(x, y, 0.4, bark),
        shape.vertex(-x, -y, 0.4, bark),
      );
    }
  }
  const rings = [
    [0.68, 0.31, 0.26],
    [1, 0.59, 0.55],
    [0.68, 0.87, 0.9],
  ];
  const rows = rings.map(([radius, z, brightness]) =>
    circle.map(([x, y]) =>
      model.vertex(x * radius, y * radius, z, green, brightness * (1 - 0.27 * x - 0.15 * y)),
    ),
  );
  for (let r = 1; r < rows.length; r++) {
    const a = rows[r - 1],
      b = rows[r];
    a.forEach((v, i) => {
      const j = (i + 1) % a.length;
      model.quad(v, a[j], b[j], b[i]);
    });
  }
  const crown = rows[rows.length - 1];
  const tip = model.vertex(0, 0, 1, green);
  crown.forEach((v, i) => model.triangle(v, crown[(i + 1) % crown.length], tip));

  // Keep the silhouette, trunk and colour at distance with one crown ring (12 triangles total).
  const bottom = distant.vertex(0, 0, 0.24, green, 0.26);
  const top = distant.vertex(0, 0, 1, green);
  const ring = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ].map(([x, y]) => distant.vertex(x, y, 0.59, green, 0.55 * (1 - 0.27 * x - 0.15 * y)));
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    distant.triangle(a, b, top);
    distant.triangle(b, a, bottom);
  });

  return { detailed: model.geometry(), simple: distant.geometry() };
}

export function tree<C>(x: number, y: number, seed: number, foliage: C[]) {
  const radius = seed % 8 === 0 ? 2 : 2.8 + (seed % 5) * 0.63;
  const height = seed % 8 === 0 ? 14 : 6.5 + radius * 0.86;
  return { x, y, radius, height, color: foliage[seed % foliage.length] };
}
