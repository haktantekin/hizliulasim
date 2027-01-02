import type { Coordinate } from './contracts.ts';
import { mobilityArea } from './mobility.ts';

// 2 x 2 Terrarium tiles at z12, plus one eastern column and southern row.
// Bilinear samples at the seam therefore need only one block.
export const terrainGrid = { left: 2365, top: 1525, columns: 13, rows: 8, side: 512 };
const stride = terrainGrid.side + 1;
export const terrainBytes = stride * stride * 2;
export const terrainPath = (block: number) => '/terrain/istanbul-v2/' + block + '.bin';

function pixel([lat, lon]: Coordinate) {
  const [south, west, north, east] = mobilityArea;
  if (lat < south || lat > north || lon < west || lon > east) return;
  const { left, top, side, columns } = terrainGrid;
  const x = ((lon + 180) / 360 * 4096 - left) * 256 - 0.5;
  const y = ((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * 2048 - top) * 256 - 0.5;
  const col = Math.floor(x / side), row = Math.floor(y / side);
  return { x: x % side, y: y % side, col, row, block: row * columns + col };
}

export function hasTerrain(point: Coordinate) {
  return !!pixel(point);
}

// Include intervening blocks even for a long straight segment with few vertices.
export function terrainBlocks(lines: Coordinate[][]) {
  const keys = new Set<number>();
  for (const line of lines) {
    let previous: ReturnType<typeof pixel>;
    for (const point of line) {
      const p = pixel(point);
      if (!p) continue;
      const a = previous ?? p;
      for (let row = Math.min(a.row, p.row); row <= Math.max(a.row, p.row); row++)
        for (let col = Math.min(a.col, p.col); col <= Math.max(a.col, p.col); col++)
          keys.add(row * terrainGrid.columns + col);
      previous = p;
    }
  }
  return [...keys].sort((a, b) => a - b);
}

export function terrainView(bytes: Uint8Array) {
  if (bytes.byteLength !== terrainBytes) throw Error('Invalid terrain size');
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function terrainSampler(read: (block: number) => DataView | undefined) {
  return (point: Coordinate) => {
    const position = pixel(point);
    if (!position) return;
    const grid = read(position.block);
    if (!grid) return;
    const { x, y } = position;
    const i = Math.floor(x), j = Math.floor(y), dx = x - i, dy = y - j;
    const row = (k: number) => {
      const offset = (k * stride + i) * 2;
      const a = grid.getInt16(offset, true), b = grid.getInt16(offset + 2, true);
      return a === -32768 || b === -32768 ? NaN : (1 - dx) * a + dx * b;
    };
    const meters = ((1 - dy) * row(j) + dy * row(j + 1)) / 4;
    return Number.isFinite(meters) ? meters : undefined;
  };
}
