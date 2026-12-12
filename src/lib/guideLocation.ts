// These five records contain a longitude in the latitude field. A swapped
// value alone cannot identify a pedestrian entrance. Omit the invalid point
// until a corrected CMS position is available, including in structured data.
const misplacedIstanbulGuides = new Set([26667, 26678, 26670, 26673, 26681]);

export function normalizeGuideLocation(id: number, latitude: number, longitude: number) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  if (misplacedIstanbulGuides.has(id)
    && (latitude < 40.7 || latitude > 41.7 || longitude < 27.8 || longitude > 30)) return undefined;
  return { latitude, longitude };
}
