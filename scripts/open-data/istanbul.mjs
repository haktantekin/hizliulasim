// Run from the project root, optionally passing downloaded line and pier GeoJSON paths.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

async function source(id, local) {
  if (local) return JSON.parse(await readFile(local, 'utf8')).features;
  const meta = await fetch('https://data.ibb.gov.tr/api/3/action/package_show?id=' + id).then((r) =>
    r.json(),
  );
  const { url } = meta.result.resources.find((r) => r.format.toLowerCase() === 'geojson');
  assert.equal(new URL(url).origin, 'https://data.ibb.gov.tr');
  return (await fetch(url).then((r) => r.json())).features;
}

function coords([lng, lat]) {
  assert(lng > 27 && lng < 31 && lat > 40 && lat < 42);
  return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
}
const lines = (await source('deniz-ulasim-hatlari-vektor-verisi', process.argv[2]))
  .map(({ properties: p, geometry: g }) => {
    assert(g.type === 'LineString' && p.ISIM_HAT && p.HAT_ROTA && g.coordinates.length > 1);
    return { name: p.ISIM_HAT, route: p.HAT_ROTA, operator: p.TUR_HAT, path: g.coordinates.map(coords) };
  })
  .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
const piers = (await source('deniz-ulasim-istasyonlari-vektor-verisi', process.argv[3]))
  .map(({ properties: p, geometry: g }) => {
    assert(g.type === 'Point' && p.ISKELE_AD);
    const [lng, lat] = coords(g.coordinates);
    return { name: p.ISKELE_AD, lng, lat };
  })
  .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
assert(lines.length > 40 && piers.length > 70);
await writeFile(
  'src/data/istanbul-ferries.json',
  JSON.stringify({ lines, piers, date: new Date().toISOString().slice(0, 10) }) + '\n',
);
