import type { Point } from './engine-types';

// Camera and all geometry share normalized Web Mercator coordinates. Keep
// world-space subtraction in double precision until values are camera-local.
export function world([lng, lat]: Point): Point {
  return [(180 + lng) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2];
}
export function geographic([x, y]: Point): Point {
  return [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];
}
export type View = { x: number; y: number; zoom: number; pitch: number; angle: number };
export function lens(view: View, width: number, height: number) {
  const { x, y, zoom, pitch, angle } = view;
  const sin = Math.sin(pitch),
    cos = Math.cos(pitch),
    focal = height * 1.5;
  const scale = 512 * 2 ** zoom;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  function project(u: number, v: number, out = { x: 0, y: 0 }) {
    const dx = (u - x) * scale,
      dy = (v - y) * scale;
    const across = c * dx - s * dy,
      along = s * dx + c * dy;
    const depth = 1 - (along * sin) / focal;
    out.x = depth > 0 ? width / 2 + across / depth : -Infinity;
    out.y = depth > 0 ? height / 2 + (along * cos) / depth : -Infinity;
    return out;
  }
  function offset(px: number, py: number): Point {
    const along = py / (cos + (py * sin) / focal);
    const across = px * (1 - (along * sin) / focal);
    return [(across * c + along * s) / scale, (along * c - across * s) / scale];
  }
  function corners(pad = 0) {
    const w = width / 2 + pad,
      h = height / 2 + pad;
    return [offset(-w, -h), offset(w, -h), offset(w, h), offset(-w, h)].map(
      ([a, b]): Point => [a + x, b + y],
    );
  }
  return { ...view, width, height, focal, sin, cos, c, s, scale, project, offset, corners };
}
export type Lens = ReturnType<typeof lens>;
// Inverse-project the padded screen edges on the ground. Each edge is
// straight on this plane, so its two endpoints bound the whole edge.
// Reuse the output object rather than allocating corner arrays per frame.
export function routeBounds(view: Lens, out = { west: 0, east: 0, north: 0, south: 0 }) {
  const { width, height, cos, sin, focal, scale, c, s, x, y } = view;
  // The outer stroke radius is 5.8 CSS px. Include the caps and rounding.
  const w = width / 2 + 12, h = height / 2 + 12;
  out.west = out.north = Infinity;
  out.east = out.south = -Infinity;
  for (let side = -1; side <= 1; side += 2) {
    const along = (side * h) / (cos + (side * h * sin) / focal);
    const half = w * (1 - along * sin / focal) / scale;
    const u = x + along * s / scale, v = y + along * c / scale;
    const dx = half * Math.abs(c), dy = half * Math.abs(s);
    out.west = Math.min(out.west, u - dx);
    out.east = Math.max(out.east, u + dx);
    out.north = Math.min(out.north, v - dy);
    out.south = Math.max(out.south, v + dy);
  }
  return out;
}

// A WebView may deliver two touch samples together, then none in the
// following display frame. Keep at most 1.5 px for that frame, without
// predicting past the finger. A release always uses the exact anchor.
export function panFrame(view: Lens, origin: Point, x: number, y: number, smooth: boolean) {
  const [u, v] = view.offset(x, y);
  const targetX = origin[0] - u;
  const targetY = origin[1] - v;
  const dx = view.x - targetX, dy = view.y - targetY;
  const pixels = smooth ? Math.hypot(dx, dy) * view.scale : 0;
  const tail = pixels >= 0.5 ? Math.min(0.32, 1.5 / pixels) : 0;
  return { x: targetX + dx * tail, y: targetY + dy * tail, pending: tail > 0 };
}

export function anchor(
  view: View,
  point: Point,
  width: number,
  height: number,
  dx: number,
  dy: number,
): View {
  const [u, v] = lens(view, width, height).offset(dx, dy);
  return { ...view, x: point[0] - u, y: point[1] - v };
}

// Long pans should not spend the animation at street zoom over a blank
// intermediate district. Pull out to a continuous city backdrop, then home in.
export function flight(a: View, b: View, width: number) {
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  const broad = Math.log2(width / (512 * distance));
  const crossing = broad < Math.min(a.zoom, b.zoom) - 2;
  const mid = Math.max(8, Math.min(12, broad));
  const smooth = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n * n * (3 - 2 * n));
  return (t: number): View => {
    if (t >= 1) return b;
    if (t <= 0) return a;
    const w = smooth(t);
    const p = crossing ? smooth((t - 0.25) * 2) : w;
    const zoom = crossing
      ? t < 0.5
        ? a.zoom + (mid - a.zoom) * smooth(2 * t)
        : mid + (b.zoom - mid) * smooth(2 * t - 1)
      : a.zoom + (b.zoom - a.zoom) * w;
    return {
      x: a.x + (b.x - a.x) * p,
      y: a.y + (b.y - a.y) * p,
      zoom,
      pitch: a.pitch + (b.pitch - a.pitch) * w,
      angle: a.angle + (b.angle - a.angle) * w,
    };
  };
}
export type Cell = { x: number; y: number; z: number; blocks: boolean; key: string };
// During a flight the tile cache contains both neighbourhoods. Discard
// only distant geometry, with room for pitched 120m roofs and tile buffers.
export function visibleCell(view: Lens, cell: Cell) {
  const n = 2 ** cell.z;
  const reach = (view.width + view.height) * 1.6 / view.scale + 180 / 29_000_000;
  const limit = 1.5 + n * reach;
  return Math.abs(view.x * n - cell.x - 0.5) <= limit && Math.abs(view.y * n - cell.y - 0.5) <= limit;
}

export function footprint(view: Lens): Cell[] {
  if (view.zoom < 11) return [];
  const cells: Cell[] = [];
  const corners = view.corners(22);
  for (const blocks of [false, true]) {
    if (blocks && view.zoom < 14.8) continue;
    const z = Math.min(blocks ? 16 : 15, Math.floor(view.zoom)),
      n = 2 ** z;
    const xs = corners.map((p) => p[0] * n),
      ys = corners.map((p) => p[1] * n);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++)
      for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++)
        cells.push({ x, y, z, blocks, key: [+blocks, z, x, y].join('/') });
  }
  return cells.sort(
    (a, b) =>
      Number(a.blocks) - Number(b.blocks) ||
      Math.hypot(a.x + 0.5 - view.x * 2 ** a.z, a.y + 0.5 - view.y * 2 ** a.z) -
        Math.hypot(b.x + 0.5 - view.x * 2 ** b.z, b.y + 0.5 - view.y * 2 ** b.z),
  );
}

// While a distant street is missing, bring its neighbourhood into view on
// the city raster. Keep the target centred instead of stopping mid-flight
// over an unrelated area. Resume only when the road mesh can be shown.
export function approach(from: View, to: View, width: number, preview?: View, instant = false) {
  let started: number | undefined;
  let duration = 480;
  let waiting = !!preview;
  let sample = flight(from, preview ?? to, width);
  return (now: number, roads: boolean) => {
    if (instant) {
      if (!roads && preview) return { view: preview, done: false, pause: true };
      return { view: to, done: true, pause: false };
    }
    started ??= now;
    if (waiting && roads) {
      const elapsed = now - started;
      const at = sample(Math.min(1, elapsed / duration));
      sample = flight(at, to, width);
      waiting = false;
      duration = Math.max(190, duration - elapsed);
      started = now;
    }
    const progress = Math.min(1, (now - started) / duration);
    return { view: sample(progress), done: progress === 1 && !waiting, pause: progress === 1 && waiting };
  };
}
