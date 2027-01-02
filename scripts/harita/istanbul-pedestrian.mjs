// node --experimental-strip-types scripts/harita/istanbul-pedestrian.mjs pedestrian-net.json
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { candidateStreet, pedestrianAnchor, pedestrianLinks } from './pedestrian-links.mjs';
import { terrainGrid, terrainPath, terrainSampler, terrainView } from '../../src/lib/transit/walk-terrain.ts';

import { pathToFileURL } from 'node:url';
import { writeSlopes } from './istanbul-slopes.mjs';

// The local recheck uses the same geometry, restrictions and grade calculation
// in memory. It cannot replace the full-city assets.
export function compileStreets(data, access, sample, restrict, annotateOnly = false) {
  const reviewMasks = annotateOnly ? [] : undefined;
  if (data.osm3s?.timestamp_osm_base !== access.date || !data.elements?.length) throw Error('Inconsistent OSM data');
  const allowed = new Set(('footway pedestrian path living_street residential service unclassified tertiary ' +
    'tertiary_link secondary secondary_link primary primary_link track cycleway').split(' '));

  const blocked = new Set(access.features.map((f) => f.osm));
  const [s, w, n, e] = access.bbox;
  const nodes = new Map();
  function flags(t = {}) {
    if (
      ['private', 'no', 'customers', 'delivery', 'permit'].includes(t.access) ||
      ['no', 'private', 'use_sidepath'].includes(t.foot) ||
      ['stile', 'turnstile', 'kissing_gate', 'fence', 'wall', 'block'].includes(t.barrier) ||
      t.locked === 'yes' ||
      t.kerb === 'raised' ||
      t.indoor === 'yes' ||
      t.highway === 'steps' ||
      t.conveying ||
      ['impassable', 'very_horrible', 'horrible', 'very_bad'].includes(t.smoothness)
    )
      return 3;
    const foot = ['yes', 'designated', 'permissive'].includes(t.foot);
    // A sidewalk mapped as "separate" belongs to its own way. Never infer a
    // crossing from proximity or enable the carriageway for that tag alone.
    const sidewalk = ['yes', 'both', 'right', 'left'].includes(t.sidewalk) ||
      ['sidewalk:left', 'sidewalk:right', 'sidewalk:both'].some(key => t[key] === 'yes');
    if (
      !foot &&
      !sidewalk &&
      (/^(primary|secondary|cycleway)/.test(t.highway) || (t.sidewalk === 'no' && Number(t.maxspeed) >= 50))
    )
      return 3;
    const rough =
      ['gravel', 'sand', 'mud', 'dirt', 'cobblestone', 'unpaved', 'ground', 'grass'].includes(t.surface) ||
      t.smoothness === 'bad';
    return (
      (t.wheelchair === 'no' ? 1 : 0) |
      (t.stroller === 'no' ? 2 : 0) |
      (rough ? 4 : 0) |
      (t.wheelchair === 'limited' ? 8 : 0) |
      (t.stroller === 'limited' ? 16 : 0) |
      (t.highway && !foot && !sidewalk && !['pedestrian', 'footway', 'path', 'living_street'].includes(t.highway)
        ? 32
        : 0)
    );
  }
  for (const p of data.elements) {
    if (p.type !== 'node' || blocked.has('node/' + p.id) || p.lat < s || p.lat > n || p.lon < w || p.lon > e)
      continue;
    const mask = flags(p.tags);
    if ((mask & 3) !== 3) nodes.set(p.id, { point: [p.lat, p.lon], mask, anchor: pedestrianAnchor(p.tags),
      ...(restrict && { tags: p.tags, osm: p.id }) });
  }
  const xy = [],
    edges = [],
    names = new Map([['', 0]]);
  function index(node) {
    if (node.id === undefined) {
      node.id = xy.length / 2;
      xy.push(Math.round(node.point[0] * 1e6), Math.round(node.point[1] * 1e6));
    }
    return node.id;
  }
  function grade(a, b, length, t) {
    // Sample long edges as well: the two endpoints may be at the same altitude.
    const stated = /^[-+]?\d+(\.\d+)?%$/.test(t.incline) ? Math.abs(parseFloat(t.incline)) : 0;
    const count = Math.ceil(length / 18);
    let peak = stated,
      last = sample(a);
    for (let i = 1; i <= count; i++) {
      const h = sample([a[0] + ((b[0] - a[0]) * i) / count, a[1] + ((b[1] - a[1]) * i) / count]);
      if (last === undefined || h === undefined) return;
      peak = Math.max(peak, (Math.abs(h - last) * 100 * count) / length);
      last = h;
    }
    return Math.round(peak * 10);
  }
  const candidates = new Map();
  let segment = 0;
  for (const way of data.elements) {
    if (way.type !== 'way' || blocked.has('way/' + way.id)) continue;
    const t = way.tags;
    if (!allowed.has(t.highway)) continue;
    let mask = flags(t);
    const conditional = (mask & 3) === 3 && candidateStreet(t);
    // Re-evaluate every non-class restriction, including profile-specific tags.
    if (conditional) mask = flags({ ...t, highway: 'tertiary' });
    if ((mask & 3) === 3 || t.area === 'yes' || t.service === 'driveway') continue;
    const name = t['name:tr'] || t.name || (t.footway === 'crossing' ? 'Yaya geçidi' : '');
    if (!names.has(name)) names.set(name, names.size);
    for (let i = 1; i < way.nodes.length; i++) {
      const a = nodes.get(way.nodes[i - 1]),
        b = nodes.get(way.nodes[i]);
      if (!a || !b || a === b) continue;
      const length = Math.hypot((a.point[0] - b.point[0]) * 111195, (a.point[1] - b.point[1]) * 83920);
      if (length < 0.1 || length > 800) continue;
      const slope = grade(a.point, b.point, length, t);
      if (slope === undefined) continue;
      const evidence = restrict ? restrict(way, a, b, slope) : 0;
      const edgeFlags = annotateOnly ? 0 : evidence;
      if ((edgeFlags & 3) === 3) continue;
      if (conditional) {
        const edge = { id: ++segment, name, length, slope, flags: mask | edgeFlags | a.mask | b.mask | 256,
          slow: Number(t.maxspeed) <= 30, secondary: t.highway === 'secondary',
          divided: ['yes', '1', 'true', '-1'].includes(t.oneway) || t.dual_carriageway === 'yes' };
        for (const [from, to] of [[a, b], [b, a]]) {
          if (!candidates.has(from)) candidates.set(from, []);
          candidates.get(from).push({ ...edge, from, to });
        }
        continue;
      }
      a.connected = b.connected = true;
      if (['footway', 'pedestrian', 'path'].includes(t.highway) && !t.bridge && !t.tunnel)
        a.anchor = b.anchor = true;
      const one = t['oneway:foot'];
      const label = annotateOnly && evidence === 3 && !t.name && !t['name:tr']
        ? restrict?.crossingName?.(t, a, b) || name : name;
      if (!names.has(label)) names.set(label, names.size);
      reviewMasks?.push(evidence);
      edges.push(
        index(a),
        index(b),
        names.get(label),
        mask | edgeFlags | a.mask | b.mask | (one === 'yes' ? 64 : one === '-1' ? 128 : 0),
        slope,
      );
    }
  }
  const strictEdges = edges.length;
  for (const chain of pedestrianLinks(candidates)) {
    let from = index(chain[0].from);
    for (const edge of chain) {
      // Private intermediate indices retain every bend without allowing an
      // early turn that would bypass the pedestrian anchor.
      const to = index(edge === chain.at(-1) ? edge.to : { point: edge.to.point });
      edges.push(from, to, names.get(edge.name), edge.flags, edge.slope);
      from = to;
    }
  }
  return { xy, edges, names: [...names.keys()], strictEdges, reviewMasks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const access = JSON.parse(await readFile('public/terrain/istanbul-access-v2.json', 'utf8'));
  const tiles = await Promise.all(Array.from({ length: terrainGrid.columns * terrainGrid.rows },
    async (_, i) => terrainView(gunzipSync(await readFile('public' + terrainPath(i))))));
  const sample = terrainSampler(i => tiles[i]);
  const data = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const { xy, edges, names, strictEdges } = compileStreets(data, access, sample);
  if (strictEdges < 5 * 400000 || xy.length < 2 * 300000) throw Error('Incomplete pedestrian network');
  console.log({ previewEdges: (edges.length - strictEdges) / 5 });
  // HUP3: reject older readers that don't recognize the preview-only bit.
  // Two packed integer arrays followed by UTF-8 metadata. Avoid parsing
  // millions of individual JSON numbers on the first directions request.
  const header = Buffer.alloc(12);
  header.write('HUP3');
  header.writeUInt32LE(xy.length, 4);
  header.writeUInt32LE(edges.length, 8);
  const metadata = { source: access.source, license: access.license, date: access.date, bbox: access.bbox, names };
  const file = gzipSync(Buffer.concat([header, Buffer.from(Int32Array.from(xy).buffer),
    Buffer.from(Int32Array.from(edges).buffer), Buffer.from(JSON.stringify(metadata))]), { level: 9 });
  await writeFile('src/data/transit/istanbul-pedestrian-v3.bin', file);
  await writeSlopes(xy, edges);
  console.log({ nodes: xy.length / 2, edges: edges.length / 5, bytes: file.length });
}
