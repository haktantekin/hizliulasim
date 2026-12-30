import {
  addProtocol,
  type ExpressionSpecification as Expr,
  type FilterSpecification,
  type LayerSpecification,
  type StyleSpecification,
} from 'maplibre-gl';
import { FetchSource, PMTiles, Protocol } from 'pmtiles';
import { cacheArchive } from './archive-cache';
import { detailRadius, landmarkCenter } from './istanbul';

// Use local fonts and share the two local archives across map instances.
// Their compressed range caches together stay within the original 4 MiB budget.
const protocol = new Protocol();
addProtocol('pmtiles', protocol.tile);
const id: Expr = ['to-number', ['id'], 0];
const height: Expr = [
  'min',
  120,
  ['max', 3, ['coalesce', ['get', 'height'], ['+', 7, ['*', 2, ['%', id, 6]]]]],
];
const roof: Expr = [
  'match',
  ['%', id, 6],
  0,
  '#db7753',
  1,
  '#ea9871',
  2,
  '#dda88a',
  3,
  '#cc7158',
  4,
  '#9aafbb',
  '#eb895f',
];
export const building: FilterSpecification = [
  'all',
  ['==', ['geometry-type'], 'Polygon'],
  ['==', ['get', 'kind'], 'building'],
];
// Avoid overlapping the handcrafted Ortaköy neighbourhood. MapLibre evaluates
// this in tile workers, only while the detailed district layer is attached.
export const outsideModel: FilterSpecification = [
  'all',
  building,
  ['>', ['distance', { type: 'Point', coordinates: landmarkCenter }], detailRadius],
];
const label: Expr = ['coalesce', ['get', 'name:tr'], ['get', 'name'], ''];
const source = 'istanbul';
function kind(...values: string[]): Expr {
  return ['in', ['get', 'kind'], ['literal', values]];
}
// MapLibre floors minzoom when parsing a vector tile in the worker.
// Keep this boundary integral so a z10 label tile cannot also tessellate
// the roads, land and water already supplied by the overview raster.
export const overviewZoom = 11;
export const overviewId = 'istanbul-overview';
// Read only a bounded target footprint. PMTiles and normal rendering share
// the existing compressed LRU. No detached canvas or decoded map is cached.
export function warmStopTiles(points: [number, number][], signal: AbortSignal) {
  for (const [name, z] of [['istanbul-base', 15], ['istanbul-buildings', 16]] as const) {
    const archive = protocol.get(new URL('/harita-data/' + name + '.pmtiles', window.location.origin).href);
    if (!archive) continue;
    const n = 2 ** z;
    const seen = new Set<number>();
    // At 16.7 the selected marker sits above centre. A narrow phone can
    // straddle a tile boundary to either side and one row to the south.
    for (const [lng, lat] of points) {
      const u = n * (lng + 180) / 360;
      const v = n * (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2;
      const scale = 2 ** (z - 16.7) / 512;
      for (let x = Math.floor(u - 245 * scale); x <= Math.floor(u + 245 * scale); x++) {
        for (let y = Math.floor(v - 300 * scale); y <= Math.floor(v + 515 * scale); y++) {
          if (seen.size >= 6 || seen.has(y * n + x)) continue;
          seen.add(y * n + x);
          void archive.getZxy(z, x, y, signal).catch(() => {});
        }
      }
    }
  }
}

export function cityStyle(lightOverview = false): StyleSpecification {
  function tileURL(name: string, budget: number, entries: number) {
    const archive = new URL('/harita-data/' + name + '.pmtiles', window.location.origin).href;
    if (!protocol.get(archive))
      protocol.add(new PMTiles(cacheArchive(new FetchSource(archive), budget, entries)));
    return 'pmtiles://' + archive;
  }
  const layers: LayerSpecification[] = [
    { id: 'earth', type: 'background', paint: { 'background-color': '#f8ead7' } },
    {
      id: 'green',
      source,
      'source-layer': 'landuse',
      type: 'fill',
      filter: kind(
        'park',
        'garden',
        'forest',
        'wood',
        'pitch',
        'meadow',
        'nature_reserve',
        'grassland',
        'grass',
        'playground',
        'cemetery',
        'recreation_ground',
        'scrub',
        'national_park',
        'golf_course',
      ),
      paint: {
        'fill-color': ['match', ['get', 'kind'], ['forest', 'wood', 'nature_reserve'], '#abd699', '#c8e5a6'],
      },
    },
    {
      id: 'facilities',
      source,
      'source-layer': 'landuse',
      type: 'fill',
      filter: kind('hospital', 'school', 'university', 'industrial', 'pedestrian'),
      paint: {
        'fill-color': [
          'match',
          ['get', 'kind'],
          'hospital',
          '#ffd4c9',
          'industrial',
          '#dedad6',
          'pedestrian',
          '#f6e2c6',
          '#f2d9bd',
        ],
      },
    },
    {
      id: 'water',
      source,
      'source-layer': 'water',
      type: 'fill',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': '#57cdca' },
    },
    {
      id: 'seaside',
      source,
      'source-layer': 'water',
      type: 'line',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {
        'line-color': '#94e3d9',
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 17, 6],
        'line-opacity': 0.72,
      },
    },
    {
      id: 'streams',
      source,
      'source-layer': 'water',
      type: 'line',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#57cdca', 'line-width': 2 },
    },
    {
      id: 'pier',
      source,
      'source-layer': 'landuse',
      type: 'fill',
      filter: kind('pier'),
      paint: { 'fill-color': '#d4ab89' },
    },
    {
      id: 'rail',
      source,
      'source-layer': 'roads',
      type: 'line',
      filter: kind('rail', 'ferry'),
      paint: {
        'line-dasharray': [3, 3],
        'line-color': ['match', ['get', 'kind'], 'rail', '#a3898c', '#208c9e'],
        'line-width': 1.6,
      },
    },
  ];
  for (const [name, base, colour] of [
    ['path', 3, '#fff9f3'],
    ['minor_road', 7, '#fffdf8'],
    ['major_road', 12, '#fffefa'],
    ['highway', 17, '#ffe1a8'],
  ] as const) {
    for (const edge of [true, false]) {
      const w = base + (edge ? 2 : 0);
      layers.push({
        id: name + (edge ? '-border' : ''),
        source,
        'source-layer': 'roads',
        type: 'line',
        filter: kind(name),
        minzoom: name === 'path' ? 15 : 8,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': edge ? '#ddcdbb' : colour,
          'line-width': ['interpolate', ['exponential', 2], ['zoom'], 9, 0.6, 15, w * 0.5, 19, w * 8],
          'line-opacity': ['case', ['==', ['get', 'is_tunnel'], true], 0.3, 1],
        },
      });
    }
  }
  layers.push(
    {
      id: 'ground',
      source: 'blocks',
      'source-layer': 'buildings',
      type: 'fill',
      minzoom: 14,
      filter: building,
      paint: { 'fill-color': roof, 'fill-opacity': 0.65, 'fill-outline-color': '#d19276' },
    },
    {
      id: 'walls',
      source: 'blocks',
      'source-layer': 'buildings',
      type: 'fill-extrusion',
      minzoom: 14.8,
      filter: building,
      paint: {
        'fill-extrusion-height': height,
        'fill-extrusion-color': ['match', ['%', id, 4], 0, '#ffedc9', 1, '#ffefdf', 2, '#f5f1e0', '#ffe0ba'],
        'fill-extrusion-vertical-gradient': true,
        // Jumping between districts should never animate the previous facade.
        'fill-extrusion-pattern-transition': { duration: 0, delay: 0 },
      },
    },
    {
      id: 'roofs',
      source: 'blocks',
      'source-layer': 'buildings',
      type: 'fill-extrusion',
      minzoom: 14.8,
      filter: building,
      paint: {
        'fill-extrusion-base': height,
        'fill-extrusion-height': ['+', height, 0.65],
        'fill-extrusion-color': roof,
      },
    },
    {
      id: 'districts',
      source,
      'source-layer': 'places',
      type: 'symbol',
      minzoom: 8,
      maxzoom: 16,
      filter: ['all', ['has', 'name'], ['in', ['get', 'kind'], ['literal', ['locality', 'neighbourhood']]]],
      layout: {
        'text-field': label,
        'text-font': ['sans-serif'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 12, 14, 16],
        'text-padding': 10,
        'symbol-sort-key': ['to-number', ['get', 'min_zoom'], 14],
      },
      paint: { 'text-color': '#523e3a', 'text-halo-color': '#fffcf7', 'text-halo-width': 2 },
    },
    {
      id: 'street-names',
      source,
      'source-layer': 'roads',
      type: 'symbol',
      minzoom: 14,
      filter: ['all', ['has', 'name'], kind('major_road', 'minor_road', 'highway')],
      layout: {
        'symbol-placement': 'line',
        'text-field': label,
        'text-font': ['sans-serif'],
        'text-size': 12,
        'text-max-angle': 32,
        'symbol-spacing': 320,
        'text-padding': 5,
      },
      paint: { 'text-color': '#775849', 'text-halo-color': '#fffaf5', 'text-halo-width': 1.6 },
    },
  );
  // The six overview tiles contain only land, sea and roads. Keep place labels,
  // the selected line and every interactive layer independent of the backdrop.
  if (lightOverview) {
    for (const layer of layers) {
      if ('source' in layer && layer.source === source && layer.type !== 'symbol')
        layer.minzoom = Math.max(overviewZoom, layer.minzoom ?? 0);
    }
    layers.splice(1, 0, {
      id: overviewId, type: 'raster', source: overviewId, maxzoom: overviewZoom,
      paint: { 'raster-fade-duration': 0 },
    });
  }
  return {
    version: 8,
    transition: { duration: 0, delay: 0 },
    light: { anchor: 'map', color: '#fffdfa', intensity: 0.32, position: [1.2, 210, 34] },
    sources: {
      ...(lightOverview ? {
        [overviewId]: {
          type: 'raster' as const, tileSize: 512, minzoom: 8, maxzoom: 8,
          bounds: [27.87, 40.73, 30.04, 41.64] as [number, number, number, number],
          tiles: [window.location.origin + '/map-assets/istanbul-v1/{x}-{y}.webp'],
        },
      } : {}),
      istanbul: { type: 'vector', url: tileURL('istanbul-base', 1536 * 1024, 192) },
      blocks: { type: 'vector', url: tileURL('istanbul-buildings', 2560 * 1024, 384) },
    },
    layers,
  };
}
