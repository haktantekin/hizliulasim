// node --experimental-strip-types scripts/minibus/build-ankara.mjs <route-json-dir> <TUR-ADM2.geojson>
// Each input is the routecoord array from the corresponding Dolmuşla route, in [lat, lng] order.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findRouteDistricts } from '../../src/lib/minibusDistrictGeometry.ts';

const names = {
  'balgat-100-yil': 'Balgat – 100. Yıl',
  'cebeci-dortyol-bahceli': 'Cebeci – Dörtyol – Bahçeli',
  'denizciler-yasamkent': 'Denizciler – Yaşamkent',
  'elvankent-sihhiye': 'Elvankent – Sıhhiye',
  'karapinar-balgat-sihhiye': 'Karapınar – Balgat – Sıhhiye',
  'kecioren-cesme-ari-sanayi': 'Keçiören – Çeşme – Arı Sanayi',
  'kirkkonaklar-filistin-kizilay': 'Kırkkonaklar – Filistin – Kızılay',
  'oyak-sitesi-kahire-cad': 'OYAK Sitesi – Kahire Caddesi',
  'oyak-sitesi-mithatpasa-cad': 'OYAK Sitesi – Mithatpaşa Caddesi',
  'seyranbaglari-ulus': 'Seyranbağları – Ulus',
  sihhiye: 'Sıhhiye',
  'ulus-balgat-100-yil-cigdem-cukurambar': 'Ulus – Balgat – 100. Yıl – Çiğdem – Çukurambar',
  'ulus-balgat-100-yil-cigdem-mah': 'Ulus – Balgat – 100. Yıl – Çiğdem Mahallesi',
  'ulus-topraklik-sihhiye': 'Ulus – Topraklık – Sıhhiye',
  'umitkoy-cayyolu-konutkent-1-2': 'Ümitköy – Çayyolu – Konutkent 1-2',
};

const [directory, boundaryFile] = process.argv.slice(2);
const readJson = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
const inAnkara = (lat, lng) => lat > 39.7 && lat < 40.1 && lng > 32.5 && lng < 33;
const boundaries = (await readJson(boundaryFile)).features
  .filter(({ geometry }) => geometry.coordinates.flat(geometry.type === 'Polygon' ? 1 : 2)
    .some(([lng, lat]) => inAnkara(lat, lng)))
  .map(({ properties, geometry }) => ({ name: properties.shapeName, geometry }));

// Approximate local projection at 40° N. Keep the map independent of any unobserved long jumps.
function sectionsOf(points) {
  const sections = [];
  for (const [lat, lng] of points) {
    if (![lat, lng].every(Number.isFinite) || !inAnkara(lat, lng)) throw new Error('Ankara dışında koordinat');
    const last = sections.at(-1)?.at(-1);
    if (!last || Math.hypot((lat - last.lat) * 111200, (lng - last.lng) * 85300) > 600) sections.push([]);
    if (!last || last.lat !== lat || last.lng !== lng) sections.at(-1).push({ lat, lng });
  }
  return sections.filter(section => section.length > 1);
}

// Simplify each continuous section for display (Douglas–Peucker, 8 m tolerance).
function simplify(points, first = 0, last = points.length - 1) {
  const start = points[first];
  const dx = (points[last].lng - start.lng) * 85300;
  const dy = (points[last].lat - start.lat) * 111200;
  let max = 8;
  let pivot = -1;
  for (let i = first + 1; i < last; i++) {
    const x = (points[i].lng - start.lng) * 85300;
    const y = (points[i].lat - start.lat) * 111200;
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    const distance = Math.hypot(x - t * dx, y - t * dy);
    if (distance > max) { pivot = i; max = distance; }
  }
  if (pivot < 0) return [start, points[last]];
  return [...simplify(points, first, pivot).slice(0, -1), ...simplify(points, pivot, last)];
}

const lines = [];
for (const [slug, name] of Object.entries(names)) {
  const parts = sectionsOf(await readJson(join(directory, slug + '.json')));
  const districts = new Set(parts.flatMap(part => findRouteDistricts(part, boundaries).map(d => d.name)));
  if (!districts.size || parts.flat().length < 50) throw new Error('Eksik güzergâh: ' + slug);
  const sections = parts.map(part => simplify(part).map(({ lat, lng }) => [+lat.toFixed(5), +lng.toFixed(5)]));
  lines.push({ slug, name, districts: [...districts].sort((a, b) => a.localeCompare(b, 'tr')), sections });
}
const snapshot = {
  generatedAt: new Date().toISOString(),
  source: 'https://www.dolmusla.com/',
  boundaries: 'https://www.geoboundaries.org/api/current/gbOpen/TUR/ADM2/',
  lines,
};
await writeFile(new URL('../../src/data/ankara-minibus.snapshot.json', import.meta.url),
  JSON.stringify(snapshot, null, 2).replace(/\[\s+(39\.\d+|40\.\d+),\s+(32\.\d+)\s+\]/g, '[$1,$2]') + '\n');
