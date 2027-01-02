// Use the same city-clipped snapshot as the pedestrian graph.
// node --experimental-strip-types scripts/harita/istanbul-walk-access.mjs features.json crossings.json
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { mobilityArea as bbox } from '../../src/lib/transit/mobility.ts';

import { pathToFileURL } from 'node:url';

export function compileAccess(data, streets) {
  if (!data?.osm3s?.timestamp_osm_base || !data.elements?.length || !streets?.elements?.length ||
      data.osm3s.timestamp_osm_base !== streets.osm3s?.timestamp_osm_base) throw Error('Incomplete OSM data');
  const coord = (p) => [Number(p.lat.toFixed(6)), Number(p.lon.toFixed(6))];
  function axis(id) {
    // Use a mapped crossing in preference to a perpendicular of a road.
    const ways = streets.elements.filter((w) => w.nodes.includes(id) && w.geometry?.length > 1);
    const crossing = ways.find((w) => w.tags.footway === 'crossing' || w.tags.path === 'crossing');
    const road =
      crossing ?? ways.find((w) => !['footway', 'path', 'steps', 'cycleway', 'pedestrian'].includes(w.tags.highway));
    if (!road) return;
    const i = road.nodes.indexOf(id);
    const a = road.geometry[Math.max(0, i - 1)],
      b = road.geometry[Math.min(i + 1, road.geometry.length - 1)];
    const angle = Math.atan2(b.lat - a.lat, 0.755 * (b.lon - a.lon)) + (crossing ? 0 : Math.PI / 2);
    return Number(angle.toFixed(4));
  }
  function height(value) {
    const match = value
      ?.trim()
      .replace(',', '.')
      .match(/^(\d*\.?\d+)\s*(cm|m|mm)?$/);
    if (!match) return;
    return Math.round(Number(match[1]) * (match[2] === 'cm' ? 1 : match[2] === 'mm' ? 0.1 : 100));
  }
  const features = [];
  for (const { type, id, tags: t, geometry, lat, lon } of data.elements) {
    if (
      !t ||
      type === 'relation' ||
      t.indoor === 'yes' ||
      t.tunnel === 'yes' ||
      t.bridge === 'yes' ||
      (t.layer && t.layer !== '0') ||
      (t.level && t.level !== '0') ||
      t.location === 'underground' ||
      [t.access, t.foot].some((a) => a === 'no' || a === 'private')
    )
      continue;
    const steps = t.highway === 'steps';
    const heightCm = height(t['kerb:height'] ?? (t.barrier === 'kerb' ? t.height : undefined));
    if (
      !steps &&
      (t.highway === 'bus_stop' ||
        t.public_transport ||
        t.railway ||
        t.amenity ||
        t.natural ||
        t.landuse ||
        ['flush', 'lowered', 'no'].includes(t.kerb) ||
        !(t.kerb === 'raised' || heightCm > 3))
    )
      continue;
    if (type === 'way' && (!geometry || geometry.length < 2 || geometry.some((p) => !p))) continue;
    const feature = {
      kind: steps ? 'steps' : 'kerb',
      osm: type + '/' + id,
      points: type === 'node' ? [coord({ lat, lon })] : geometry.map(coord),
      name: t['name:tr'] || t.name,
      count: steps && /^[1-9]\d{0,3}$/.test(t.step_count) ? Number(t.step_count) : undefined,
      heightCm: !steps && heightCm > 3 && heightCm <= 60 ? heightCm : undefined,
      axis: type === 'node' ? axis(id) : undefined,
      ramp: t.ramp,
      chairRamp: t['ramp:wheelchair'],
      strollerRamp: t['ramp:stroller'],
      wheelchair: t.wheelchair,
      stroller: t.stroller,
    };
    features.push(feature);
  }
  return {
    source: '© OpenStreetMap contributors, ODbL 1.0',
    license: 'https://www.openstreetmap.org/copyright',
    date: data.osm3s.timestamp_osm_base,
    bbox,
    features,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [data, streets] = await Promise.all(process.argv.slice(2, 4).map(async path =>
    JSON.parse(await readFile(path, 'utf8'))));
  const access = compileAccess(data, streets);
  const { features } = access;
  const result = JSON.stringify(access);
  const counts = features.reduce((r, f) => ({ ...r, [f.kind]: (r[f.kind] || 0) + 1 }), {});
  if (!counts.kerb || !counts.steps) throw Error('Missing obstacle data');
  await mkdir('public/terrain', { recursive: true });
  await writeFile('public/terrain/istanbul-access-v2.json', result);
  console.log(counts, Buffer.byteLength(result), 'bytes');
}
