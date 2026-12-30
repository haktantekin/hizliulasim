'use client';

import L from 'leaflet';
import type { Engine, Point } from './engine-types';
import neighbourhood from './neighbourhood.json';
import lines from './line.json';
import walks from './walks.json';

const center: L.LatLngTuple = [41.04845, 29.0268];
const latLng = ([lng, lat]: number[]): L.LatLngTuple => [lat, lng];
const fromLocal = ([x, y]: number[]) => [29.03024 + x / 83960, 41.049361 - y / 111070];
const roofColors = ['#ed926c', '#d97655', '#f1ab7e', '#c96a54', '#e78757', '#9db5bc'];

// The overpass is a separate model in the 3D view, omitted from the surface roads.
// OSM ways 4476153 and 227607788.
const bridge = [
  [
    [29.0286101, 41.0509499],
    [29.0289471, 41.0506322],
    [29.0384104, 41.041567],
    [29.0400517, 41.0399594],
  ],
  [
    [29.0401723, 41.0400268],
    [29.0392628, 41.0409211],
    [29.0383486, 41.0418118],
    [29.0305053, 41.0493357],
    [29.029366, 41.0504107],
    [29.0287188, 41.051017],
  ],
];

// Reuse projected paths across tiles. Relative coordinates avoid loss of
// precision in canvas implementations with single-precision path storage.
const referenceZoom = 18;
const project = (p: number[]) => L.CRS.EPSG3857.latLngToPoint(L.latLng(latLng(p)), referenceZoom);
const origin = project([center[1], center[0]]);
const pixelsPerMeter = project([center[1] + 1 / 83960, center[0]]).x - origin.x;

function paths(groups: number[][][], closed = false) {
  const path = new Path2D();
  for (const group of groups) {
    group.forEach((p, i) => {
      const { x, y } = project(p).subtract(origin);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    if (closed) path.closePath();
  }
  return path;
}

function artwork() {
  const roofs = Array.from({ length: roofColors.length + 1 }, (): number[][][] => []);
  for (const [seed, , mosque, polygon] of neighbourhood.buildings as [
    number,
    number,
    boolean,
    number[][],
  ][]) {
    roofs[mosque ? roofColors.length : seed % roofColors.length].push(polygon.map(fromLocal));
  }
  const roads = neighbourhood.roads as [number, number[][]][];
  const trees = new Path2D();
  for (const [east, south, seed] of neighbourhood.trees) {
    const { x, y } = project(fromLocal([east, south])).subtract(origin);
    const radius = (2.3 + (seed % 4) * 0.7) * pixelsPerMeter;
    trees.moveTo(x + radius, y);
    trees.arc(x, y, radius, 0, Math.PI * 2);
  }
  return {
    land: paths(neighbourhood.land, true),
    coast: paths(neighbourhood.coasts),
    parks: paths(neighbourhood.parks, true),
    piers: paths(neighbourhood.piers, true),
    roads: [1, 2, 3, 4].map((k) =>
      paths(roads.filter(([type]) => type === k).map(([, geometry]) => geometry)),
    ),
    roofs: roofs.map((polygons) => paths(polygons, true)),
    trees,
    bridge: paths(bridge),
  };
}

class LocalTiles extends L.GridLayer {
  private readonly shapes = artwork();

  protected createTile(coords: L.Coords): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    const size = this.getTileSize().x;
    const ratio = window.devicePixelRatio > 1 ? 2 : 1;
    canvas.width = canvas.height = ratio * size;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    const scale = 2 ** (coords.z - referenceZoom);
    ctx.fillStyle = '#54cdd0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(ratio, ratio);
    ctx.translate(origin.x * scale - coords.x * size, origin.y * scale - coords.y * size);
    ctx.scale(scale, scale);
    ctx.lineJoin = ctx.lineCap = 'round';
    const fill = (path: Path2D, color: string) => {
      ctx.fillStyle = color;
      ctx.fill(path);
    };
    const stroke = (path: Path2D, color: string, meters: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.6 / scale, meters * pixelsPerMeter);
      ctx.stroke(path);
    };
    const g = this.shapes;
    stroke(g.coast, '#81dcd4', 76);
    stroke(g.coast, '#ade9d8', 32);
    stroke(g.coast, '#f9f8d9', 7);
    fill(g.land, '#f4e8ce');
    fill(g.parks, '#bedba5');
    fill(g.piers, '#d9ae89');
    fill(g.trees, '#83bf83');
    g.roads.forEach((road, i) => stroke(road, '#fffdf6', [2.6, 6, 12, 13][i]));
    g.roofs.forEach((roof, i) => {
      fill(roof, roofColors[i] ?? '#6c91a7');
      stroke(roof, '#85543f80', 0.55);
    });
    stroke(g.bridge, '#8798a7', 15);
    stroke(g.bridge, '#c7d2d8', 12);
    return canvas;
  }
}

export function createFallback(container: HTMLElement, onMove: () => void, onUserMove: () => void): Engine {
  const map = L.map(container, {
    zoomControl: false,
    attributionControl: false,
    preferCanvas: true,
    zoomSnap: 0.1,
    zoomAnimation: false,
    fadeAnimation: false,
    inertia: false,
    minZoom: 15,
    maxZoom: 20,
    maxBounds: [
      [41.039, 29.014],
      [41.059, 29.043],
    ],
    maxBoundsViscosity: 1,
  });
  function reset() {
    const width = Math.max(1, container.clientWidth);
    const zoom = referenceZoom + Math.log2(width / (850 * pixelsPerMeter));
    map.setView(center, zoom, { animate: false });
  }
  reset();
  new LocalTiles({ tileSize: 256, noWrap: true, keepBuffer: 1 }).addTo(map);
  const routes = L.layerGroup().addTo(map);
  const draw = (path: number[][], color: string, weight: number, dashArray?: string) => {
    L.polyline(path.map(latLng), { color, weight, dashArray, interactive: false, smoothFactor: 0.4 }).addTo(
      routes,
    );
  };
  map.on('move resize', onMove);
  map.on('dragstart boxzoomstart', onUserMove);
  const userEvent = () => onUserMove();
  const events = ['wheel', 'dblclick', 'keydown', 'touchmove'];
  events.forEach((type) => container.addEventListener(type, userEvent, { passive: true }));
  const resize = new ResizeObserver(() => map.invalidateSize({ animate: false }));
  resize.observe(container);

  return {
    project: (p) => map.latLngToContainerPoint(latLng(p)),
    show(direction, walk) {
      routes.clearLayers();
      const route = lines[direction].path;
      draw(route, '#ffffff', 10);
      draw(route, '#f76a0b', 6);
      if (walk) {
        draw(walks[walk].path, '#ffffff', 8);
        draw(walks[walk].path, '#1657c6', 5, '2 8');
      }
    },
    zoom: (delta) => map.setZoom(map.getZoom() + delta, { animate: false }),
    focus: (point, zoom) =>
      map.setView(latLng(point), zoom === undefined ? map.getZoom() : zoom + 1, { animate: false }),
    fit(points: Point[]) {
      if (!points.length) return;
      const { x, y } = map.getSize();
      const side = Math.min(50, x * 0.13);
      map.fitBounds(L.latLngBounds(points.map(latLng)), {
        paddingTopLeft: [side, Math.min(95, y * 0.22)],
        paddingBottomRight: [side, Math.min(210, y * 0.33)],
        maxZoom: 19,
        animate: false,
      });
    },
    reset,
    rotate() {},
    tilt() {},
    destroy() {
      resize.disconnect();
      events.forEach((type) => container.removeEventListener(type, userEvent));
      map.off('move resize', onMove);
      map.off('dragstart boxzoomstart', onUserMove);
      map.remove();
    },
  };
}
