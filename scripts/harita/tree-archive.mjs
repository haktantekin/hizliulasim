import { gzipSync } from 'node:zlib';
import { tileCount, tileBytes, treePage, treeSlot } from '../../src/app/harita/ortakoy/tree-grid.ts';

// Pack a 4 × 4 neighbourhood into one independently readable range. The 26,000-byte
// tree mask is followed by the points in the same neighbourhood.
export function packGroves(groups, points) {
  const pages = new Map();
  for (const [key, value] of Object.entries(groups)) {
    const x = Math.floor(Number(key) / tileCount);
    const y = Number(key) % tileCount;
    const page = treePage(x, y);
    if (!pages.has(page)) pages.set(page, Buffer.alloc(tileBytes * 16));
    const mask = Buffer.from(value, 'base64');
    if (mask.length !== tileBytes) throw Error('Invalid tree mask');
    mask.copy(pages.get(page), treeSlot(x, y) * tileBytes);
  }
  for (const id of Object.keys(points)) {
    if (!pages.has(+id)) pages.set(+id, Buffer.alloc(tileBytes * 16));
  }
  let offset = 0;
  const index = {};
  const chunks = [];
  for (const [id, page] of pages) {
    const chunk = gzipSync(Buffer.concat([page, Buffer.from(JSON.stringify(points[id] ?? []))]), {
      level: 6,
    });
    index[id] = [offset, chunk.length];
    offset += chunk.length;
    chunks.push(chunk);
  }
  return { index, bytes: Buffer.concat(chunks) };
}
