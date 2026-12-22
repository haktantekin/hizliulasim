import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import test from 'node:test';

const sourceRoot = join(process.cwd(), 'src');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return ['.ts', '.tsx'].includes(extname(entry.name)) && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

const plannerView = join(sourceRoot, 'components', 'transit', 'TransitLeafletView.tsx');

test('the shared route renderer has a fullscreen frame in embeds and a viewport-sized planner', () => {
  const files = sourceFiles(sourceRoot).map(path => ({ path, source: readFileSync(path, 'utf8') }));
  const consumers = (module: string) => files
    .filter(({ source }) => source.includes('/' + module + "'") || source.includes('/' + module + '"'))
    .map(({ path }) => path);
  const host = join(sourceRoot, 'components', 'transit', 'TransitExploreMap.tsx');
  const planner = join(sourceRoot, 'components', 'transit', 'TransitPlanner.tsx');
  const route = join(sourceRoot, 'app', 'yol-tarifi', 'page.tsx');
  const shared = join(sourceRoot, 'components', 'transit', 'DirectionsMap.tsx');
  const road = join(sourceRoot, 'components', 'transit', 'RoadDirections.tsx');
  assert.deepEqual(consumers('TransitLeafletView'), [shared]);
  assert.deepEqual(consumers('DirectionsMap').sort(), [host, planner, road].sort());
  assert.match(readFileSync(shared, 'utf8'), /function SimpleDirectionsMap[\s\S]*?<MapFullscreenFrame[^>]*>\s*<DirectionsMap[\s\S]*?<\/MapFullscreenFrame>/);
  assert.match(readFileSync(road, 'utf8'), /<SimpleDirectionsMap/);
  assert.deepEqual(consumers('TransitExploreMap'), [planner]);
  const controls = readFileSync(planner, 'utf8');
  assert.ok(controls.includes("const compact = variant !== 'full'"));
  assert.match(controls, /if \(compact\) return [^;]+<SimpleDirectionsMap[^;]+;[\s\S]*<TransitExploreMap/);
  assert.match(readFileSync(plannerView, 'utf8'), /map-fullscreen-canvas h-full/);
  assert.match(readFileSync(host, 'utf8'), /<section[^>]+absolute inset-0/);
  assert.match(readFileSync(route, 'utf8'), /<main data-transit-map-screen[^>]+h-dvh w-full/);
  assert.match(readFileSync(route, 'utf8'), /<TransitPlanner[\s\S]*?variant="full"/);
});

test('every embedded map uses the shared fullscreen frame', () => {
  const uncovered = sourceFiles(sourceRoot)
    .filter((path) => path !== plannerView) // Full-page map covered by the viewport assertions above.
    .filter((path) => {
      const source = readFileSync(path, 'utf8');
      return /(?:\bL|\bleaflet)\.map\(|<iframe\b/.test(source) && !source.includes('MapFullscreenFrame');
    })
    .map((path) => relative(process.cwd(), path));

  assert.deepEqual(uncovered, []);
});

test('every Leaflet map removes the library prefix and keeps OSM tile attribution', () => {
  const files = sourceFiles(sourceRoot);
  const mapsWithoutCompactCredit = files
    .filter((path) => /(?:\bL|\bleaflet)\.map\(/.test(readFileSync(path, 'utf8')))
    .filter((path) => !readFileSync(path, 'utf8').includes('compactLeafletAttribution'))
    .map((path) => relative(process.cwd(), path));
  const tilesWithoutOsmCredit = files
    .filter((path) => readFileSync(path, 'utf8').includes('tileLayer('))
    .filter((path) => !readFileSync(path, 'utf8').includes('OPENSTREETMAP_ATTRIBUTION'))
    .map((path) => relative(process.cwd(), path));

  assert.deepEqual(mapsWithoutCompactCredit, []);
  assert.deepEqual(tilesWithoutOsmCredit, []);
});
