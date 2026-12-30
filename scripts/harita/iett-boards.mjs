// Offline, version-pinned join. Never infer a platform from the name of an
// OSM POI or from the closest stop on the opposite side of the street.
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import {
  parseIettStaticDirectory,
  parseIettStaticLine,
  parseIettStaticManifest,
  parseIettStaticPointer,
} from '../../src/lib/iett-static/contracts.ts';
import { getIettServiceDisplayCode } from '../../src/lib/iett-route-variant-codes.ts';
import { repairTurkishMojibake } from '../../src/lib/textEncoding.ts';
import { treePage, tileCount } from '../../src/app/harita/ortakoy/tree-grid.ts';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const clean = (s) =>
  repairTurkishMojibake(s ?? '')
    .trim()
    .replace(/\s+/gu, ' ');
function verified(file, sha256) {
  const data = readFileSync(file);
  if (createHash('sha256').update(data).digest('hex') !== sha256) throw Error('Invalid IETT file ' + file);
  return data;
}

export function stopPoints(pages, stops) {
  const result = {};
  for (const [key, list] of Object.entries(pages)) {
    result[key] = list.filter((row) => row[2] !== 'bus_stop');
  }
  for (const stop of stops) {
    const x = stop.XKOORDINATI,
      y = stop.YKOORDINATI;
    if (x < 27.87 || x > 30.04 || y < 40.73 || y > 41.64) continue;
    const key = treePage(
      Math.floor((x / 360 + 0.5) * tileCount),
      Math.floor(((1 - Math.asinh(Math.tan((y * Math.PI) / 180)) / Math.PI) * tileCount) / 2),
    );
    (result[key] ??= []).push([
      Math.round(x * 100000),
      Math.round(y * 100000),
      'bus_stop',
      clean(stop.SDURAKADI),
      stop.SDPICARETNO,
    ]);
  }
  return result;
}

export function lineStops(line, catalog) {
  const code = line.line.SHATKODU;
  const result = [];
  const add = (stop, direction, terminal, pattern) => {
    const display = getIettServiceDisplayCode(code, pattern);
    result.push([stop, { lineCode: display, direction: clean(terminal), way: direction, pattern }]);
  };
  if (code === '19V') {
    // The hospital branch and the normal route are both published under 19V.
    for (const pattern of catalog.patterns) {
      if (!line.schedules.some((s) => s.SGUZERAH === pattern.id && s.SYON === pattern.direction)) continue;
      const terminal = catalog.stops[pattern.stops.at(-1)].name;
      for (const i of pattern.stops) add(catalog.stops[i].code, pattern.direction, terminal, pattern.id);
    }
    if (result.length) return result;
  }
  const ringWays = new Set();
  for (const way of ['D', 'G']) {
    const rows = line.stops.filter((s) => s.YON === way).sort((a, b) => a.SIRANO - b.SIRANO);
    if (!rows.length) continue;
    if (rows[0].DURAKADI === rows.at(-1).DURAKADI) ringWays.add(way);
    const signs = new Set(
      line.schedules
        .filter((s) => s.SYON === way)
        .map((s) => clean(s.GUZERGAH_ISARETI))
        .filter((s) => s && !/\(ring\)/iu.test(s)),
    );
    // A ring can include both legs. Only split when the unambiguous
    // non-ring terminus actually occurs between the endpoints.
    const split =
      ringWays.has(way) && signs.size === 1 ? rows.findIndex((s) => signs.has(clean(s.DURAKADI))) : -1;
    for (const [i, row] of rows.entries()) {
      const terminal = split > 0 && i < split ? rows[split].DURAKADI : row.YON_ADI || rows.at(-1).DURAKADI;
      add(row.DURAKKODU, way, terminal);
    }
  }
  // Keep the regular line link when a ring duplicates its return leg.
  return result.sort((a, b) => Number(ringWays.has(a[1].way)) - Number(ringWays.has(b[1].way)));
}

// Use exactly the same direction labels and variant IDs as the stop cards.
// Split two-leg ring routes at the sign change, sharing the turning stop.
export function directedPlans(line, catalog, entries) {
  const positions = new Map(
    line.stops.map((s) => [
      s.DURAKKODU,
      { code: s.DURAKKODU, name: clean(s.DURAKADI), point: [+s.XKOORDINATI, +s.YKOORDINATI] },
    ]),
  );
  if (line.line.SHATKODU === '19V')
    for (const s of catalog.stops)
      positions.set(s.code, { code: s.code, name: clean(s.name), point: [s.longitude, s.latitude] });
  const plans = [];
  for (const [code, info] of entries) {
    const last = plans.at(-1);
    const stop = positions.get(code);
    if (!stop || !stop.point.every(Number.isFinite)) throw Error('Missing IETT stop position ' + code);
    if (
      !last ||
      last.pattern !== info.pattern ||
      last.way !== info.way ||
      last.direction !== info.direction
    ) {
      if (last && last.pattern === info.pattern && last.way === info.way && last.direction === stop.name)
        last.stops.push(stop);
      plans.push({ ...info, stops: [] });
    }
    plans.at(-1).stops.push(stop);
  }
  return plans;
}

// Input is a local mirror of the immutable CMS package. No network access at runtime for static lines.
export function buildStopBoards(pages, folder, output) {
  const pointer = parseIettStaticPointer(json(join(folder, 'current.json')));
  const src = join(folder, 'versions', pointer.version);
  const manifest = parseIettStaticManifest(
    JSON.parse(verified(join(src, 'manifest.json'), pointer.manifestSha256)),
  );
  if (manifest.version !== pointer.version) throw Error('IETT version mismatch');
  const read = (file) => JSON.parse(gunzipSync(verified(join(src, file), manifest.files[file].sha256)));
  const { stops } = parseIettStaticDirectory(read(manifest.indexes.directory));
  const catalog = json('src/data/iett-19v-patterns.snapshot.json');
  const byCode = new Map(stops.map((s) => [s.SDPICARETNO, new Map()]));
  const routes = join(output, 'iett', pointer.version, 'routes');
  mkdirSync(routes, { recursive: true });
  for (const [code, file] of Object.entries(manifest.indexes.lines)) {
    const line = parseIettStaticLine(read(file));
    if (line.line.SHATKODU !== code) throw Error('IETT line mismatch');
    if (!/^[A-Z0-9-]+$/.test(code)) throw Error('Unsafe IETT route name');
    const entries = lineStops(line, catalog);
    const plans = directedPlans(line, catalog, entries);
    writeFileSync(join(routes, code + '.json'), JSON.stringify(plans));
    for (const [stop, info] of entries) {
      const board = byCode.get(stop);
      if (!board) continue;
      const key = info.lineCode + '|' + info.direction;
      if (!board.has(key)) board.set(key, info);
    }
  }
  const chunks = new Map();
  const compare = new Intl.Collator('tr', { numeric: true });
  let active = 0;
  for (const [code, lines] of byCode) {
    if (lines.size) active++;
    const prefix = code.slice(0, -2) || '0';
    if (!chunks.has(prefix)) chunks.set(prefix, {});
    chunks.get(prefix)[code] = [...lines.values()].sort(
      (a, b) => compare.compare(a.lineCode, b.lineCode) || compare.compare(a.direction, b.direction),
    );
  }
  const out = join(output, 'iett', pointer.version);
  mkdirSync(out, { recursive: true });
  for (const [key, chunk] of chunks) writeFileSync(join(out, key + '.json'), JSON.stringify(chunk));
  console.log('IETT', { stops: stops.length, active, lines: manifest.counts.lines, chunks: chunks.size });
  return { points: stopPoints(pages, stops), version: pointer.version };
}
