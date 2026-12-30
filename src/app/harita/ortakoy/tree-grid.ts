// One bit per possible tree. Keep the jitter and colour seed reproducible
// in both the offline street-clearance check and the local renderer.
export const side = 114;
export function sample(key: number, index: number) {
  const u = 4 + Math.floor(index / side) * 9;
  const v = 4 + (index % side) * 9;
  const mix = Math.imul(key, 2654435761) ^ Math.imul(u, 2246822519) ^ Math.imul(v, 3266489917);
  const hash = Math.imul(mix ^ (mix >>> 16), 0x45d9f3b) >>> 0;
  return { x: u + (hash % 5) - 2, y: v + ((hash >>> 8) % 5) - 2, hash };
}

export const treeLimit = (mobile: boolean) => (mobile ? 1100 : 3200);

export const tileCount = 32768;
export const tileBytes = Math.ceil((side * side) / 8);
export function treePage(x: number, y: number) {
  return Math.floor(x / 4) * tileCount + Math.floor(y / 4);
}
export function treeSlot(x: number, y: number) {
  return (x % 4) * 4 + (y % 4);
}
