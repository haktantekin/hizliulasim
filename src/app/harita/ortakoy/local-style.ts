import type { StyleSpecification } from 'maplibre-gl';
import type { Feature, Position } from 'geojson';
import place from './neighbourhood.json';

const strokes = (points: Position[], kind: string): Feature => ({
  type: 'Feature',
  properties: { kind },
  geometry: { type: 'LineString', coordinates: points },
});
function area(points: Position[], kind: string, color = ''): Feature {
  const ring = points.slice();
  const a = points[0],
    b = points.at(-1)!;
  if (a[0] !== b[0] || a[1] !== b[1]) ring.push(a);
  return { type: 'Feature', properties: { kind, color }, geometry: { type: 'Polygon', coordinates: [ring] } };
}

export function plan(): StyleSpecification {
  const local = (x: number, y: number) => [29.03024 + x / 83960, 41.049361 - y / 111070];
  const features: Feature[] = [];
  for (const coast of place.coasts) features.push(strokes(coast, 'shore'));
  for (let x = -1060; x < 1100; x += 26)
    for (let y = -820; y < 1000; y += 26) {
      const seed = Math.sin(x * 0.5 + y * 0.48),
        m = x + seed * 17,
        n = y + Math.sin(x + 0.01 * y) * 8;
      if (seed > 0.36)
        features.push(
          strokes([local(m, n), local(m + 4, n - 1), local(m + 8, n), local(m + 11, n - 1)], 'ripple'),
        );
    }
  for (const g of place.land) features.push(area(g, 'land'));
  for (const g of place.parks) features.push(area(g, 'park'));
  for (const g of place.piers) features.push(area(g, 'pier'));
  for (const [k, g] of place.roads) features.push(strokes(g as number[][], 'road' + k));
  const palette = ['#dc8162', '#e99776', '#dd7051', '#ba765b', '#ee926b', '#a1babe'];
  for (const [seed, , , ring] of place.buildings) {
    features.push(
      area(
        (ring as number[][]).map(([x, y]) => local(x, y)),
        'house',
        palette[Number(seed) % palette.length],
      ),
    );
  }
  features.push(strokes([local(-132, -180), local(828, 1042)], 'bridge'));
  const layers: StyleSpecification['layers'] = [
    { id: 'sea', type: 'background', paint: { 'background-color': '#52cbd0' } },
  ];
  const stroke = (id: string, kind: string, color: string, width: number, opacity = 1) => {
    layers.push({
      id,
      type: 'line',
      source: 'district',
      filter: ['==', 'kind', kind],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, width * 0.28, 19, width * 8.9],
        'line-color': color,
        'line-opacity': opacity,
      },
    });
  };
  const fill = (id: string, color: string) =>
    layers.push({
      id,
      type: 'fill',
      source: 'district',
      filter: ['==', 'kind', id],
      paint: { 'fill-color': color },
    });
  stroke('shallows', 'shore', '#73dfd9', 132);
  stroke('surf', 'shore', '#92e8dc', 61);
  stroke('ripples', 'ripple', '#d2faf5', 1.45, 0.64);
  stroke('foam', 'shore', '#dbfff4', 15);
  fill('land', '#f1e6cc');
  fill('park', '#bed99e');
  stroke('seawall', 'shore', '#fff9e7', 3.4);
  fill('pier', '#dca777');
  for (const lane of [1, 2, 3, 4]) {
    const road = 'road' + lane,
      width = [0, 2.8, 6, 12.6, 13][lane];
    stroke('curb' + lane, road, '#deceb5', width + 1.3);
    stroke(road, road, lane === 4 ? '#c2c7c2' : '#fffcef', width);
  }
  stroke('bridge', 'bridge', '#a6b4bc', 31);
  layers.push({
    id: 'footprints',
    type: 'fill',
    source: 'district',
    filter: ['==', 'kind', 'house'],
    paint: { 'fill-color': ['get', 'color'], 'fill-outline-color': '#b67560' },
  });
  return {
    version: 8,
    sources: {
      district: {
        type: 'geojson',
        data: { type: 'FeatureCollection', features },
        tolerance: 0.2,
        maxzoom: 17,
      },
    },
    layers,
  };
}
