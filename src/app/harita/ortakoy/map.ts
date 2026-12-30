import { initialFilters, type Filters } from './layers';
import type { MapRow } from './groves';
import { placeOverlay, type CityPlace } from './places';
import { Map as GLMap, LngLat, getVersion, type StyleSpecification, type GeoJSONSource, type VectorTileSource } from 'maplibre-gl';
import type { Feature, FeatureCollection, Position } from 'geojson';
import { cityBounds, inOrtakoy, pixelBudget } from './istanbul';
import type { Direction, Engine, Point, Walk } from './engine-types';
import { paths, routes } from './data';
import { detailDistrict } from './district-borders';
import { treeStore } from './groves';
import { projectPins } from './service-pins';
import { facadePattern } from './windows';
import { building, outsideModel, overviewId, overviewZoom, warmStopTiles } from './city-style';

const strokes = (points: Position[], kind: string): Feature => ({
  type: 'Feature',
  properties: { kind },
  geometry: { type: 'LineString', coordinates: points },
});
function lines(d: Direction, walk: Walk | null): FeatureCollection {
  const features = [strokes(routes[d].path, 'bus')];
  if (walk) features.push(strokes(paths[walk].path, 'walk'));
  return { type: 'FeatureCollection', features };
}
export function createEngine(
  container: HTMLElement,
  onMove: () => void,
  onUserMove: () => void,
  onLoad: () => void,
  onFallback: () => void,
  onTilt: (value: boolean) => void,
  style: StyleSpecification,
  city: boolean,
  onArea: (near: boolean) => void,
  onPlace: (place: CityPlace) => void,
  planner?: { lineView?: boolean; frameRoute?: (map: GLMap) => void; ready: (map: GLMap) => void; center: Point; zoom?: number; pitch?: number; offset: () => Point; following: () => boolean },
): Engine {
  const home = () => {
    const w = container.clientWidth,
      h = container.clientHeight,
      small = w < 700;
    const width = Math.min(w / (small ? 566 : 860), (h - 75) / 415);
    return {
      center: (small ? [29.02723, 41.04845] : [29.02685, 41.04846]) as Point,
      zoom: Math.max(15.15, Math.log2(59100 * width)),
      bearing: small ? 26 : -4,
      pitch: 47,
    };
  };
  const mobile = matchMedia('(pointer:coarse)').matches || container.clientWidth < 700;
  // A pitched map can show a roof even when its footprint falls in the
  // next tile below the screen. Fetch that edge without shifting the pins.
  const overscan = city ? 24 : 0;
  const surface = city ? document.createElement('div') : container;
  if (city) {
    Object.assign(surface.style, { position: 'absolute', inset: '0 0 -' + overscan + 'px' });
    container.append(surface);
  }
  const compact = !!planner && mobile && city;
  const directLine = compact && !!planner?.lineView;
  // A stop-to-stop pan can cross a couple of tile rows. Reusing their
  // decoded geometry avoids re-uploading the same street and building buffers
  // on the way back. Keep the tighter budget on long journey navigation.
  const mobileTileLimit = directLine ? 6 : planner ? 0 : 3;
  // In 3D the opaque roofs and walls already cover the flat building layer.
  // Stop tessellating that footprint a third time at street level.
  const flatBuildings = compact && style.layers.find(layer => layer.id === 'ground');
  if (flatBuildings && (planner?.pitch ?? 47) >= 4) flatBuildings.maxzoom = 14.8;
  const map = new GLMap({
    container: surface,
    ...home(),
    ...(planner ? { center: planner.center, bearing: 0, zoom: planner.zoom ?? 16.7, pitch: planner.pitch ?? 47 } : {}),
    style,
    ...(city ? { maxBounds: cityBounds, maxTileCacheSize: mobile ? mobileTileLimit : 32 } : {}),
    minZoom: city ? 8 : 13.7,
    maxZoom: 19.25,
    maxPitch: mobile ? 50 : 61,
    attributionControl: false,
    renderWorldCopies: false,
    // Bound the drawing buffer on high-density mobile displays. DOM labels stay native.
    // One CSS pixel per map pixel on compact line views. The opaque stop
    // sheet and labels stay at native resolution, as do all DOM controls.
    pixelRatio: planner && mobile ? Math.min(directLine ? 1 : 1.25, devicePixelRatio) : pixelBudget(devicePixelRatio, mobile),
    canvasContextAttributes: { antialias: !mobile || !city, desynchronized: compact },
    fadeDuration: 0,
    refreshExpiredTiles: false,
  });
  const fov = map.getVerticalFieldOfView();
  function syncViewport() {
    const h = container.clientHeight;
    if (!overscan || !h) return;
    // Keep the original camera's focal length for the visible viewport.
    map.setVerticalFieldOfView(
      (360 / Math.PI) * Math.atan(Math.tan((fov * Math.PI) / 360) * (1 + overscan / h)),
    );
  }
  if (overscan) {
    map.setPadding({ bottom: overscan });
    syncViewport();
  }
  planner?.frameRoute?.(map);
  let tracing = false;
  let warming: AbortController | undefined;
  let cancelCoverage = () => {};
  // The camera can cross kilometres in 480 ms. Don't queue dozens of
  // meshes that will leave the view before they reach the GPU. The low
  // zoom backdrop and the line keep their ordinary coverage throughout.
  function constrainFlight(destination: Point, toOverview = false) {
    cancelCoverage();
    const a = map.getCenter();
    const b = LngLat.convert(destination);
    const fromOverview = map.getZoom() < 14;
    if (!toOverview && !fromOverview && a.distanceTo(b) < 650) return;
    const release: (() => void)[] = [];
    // Retire the street buffers when returning to the city overview. A
    // normal stop-to-stop move can still reuse its six neighbouring tiles.
    const retireStreet = toOverview && getVersion() === '5.24.1';
    if (retireStreet) {
      for (const id of ['blocks', 'istanbul', 'line22']) {
        const manager = map.style.tileManagers?.[id];
        if (!manager?._outOfViewCache) continue;
        const limit = manager._maxTileCacheSize;
        manager._maxTileCacheSize = 0;
        manager._outOfViewCache.setMaxSize(0);
        release.push(() => { manager._maxTileCacheSize = limit; });
      }
    }
    const ends = (toOverview ? [a] : [a, b]).map(p => [(p.lng + 180) / 360,
      (1 - Math.asinh(Math.tan(p.lat * Math.PI / 180)) / Math.PI) / 2]);
    // When crossing the city scale, reuse the backdrop at intermediate
    // zooms. Building road meshes for each passing zoom competes with the
    // final overview tiles. Restore normal coverage on finish or interrupt.
    const backdrop = (toOverview || map.getZoom() < overviewZoom) && !!map.getLayer(overviewId);
    if (backdrop) {
      // On the return trip keep a backdrop behind the retiring street
      // tiles even while the camera is still close to the selected bus.
      map.setLayerZoomRange(overviewId, 8, retireStreet ? 16 : 15);
      release.push(() => {
        if (map.getLayer(overviewId)) map.setLayerZoomRange(overviewId, 8, overviewZoom);
      });
    }
    for (const name of ['istanbul', 'blocks']) {
      const source = map.getSource<VectorTileSource>(name);
      if (!source || typeof source.hasTile !== 'function') continue;
      const original = source.hasTile;
      source.hasTile = function (id) {
        if (!original.call(this, id)) return false;
        const { x, y, z } = id.canonical;
        if (z < (backdrop ? 15 : 14)) return !backdrop || z < overviewZoom;
        if (retireStreet && backdrop)
          return !!map.style.tileManagers[name]?.getTile(id);
        // When starting at city zoom, the final coverage will be requested
        // on moveend. Keep expensive building parsing out of the camera frames.
        if (fromOverview && name === 'blocks') return false;
        const n = 2 ** z;
        // On the way back to the full line the final view has no 3D tiles.
        // Retain the origin, without building a street-level midpoint.
        return ends.some(([u, v]) => Math.abs(x + 0.5 - n * u) <= 1.55 && Math.abs(y + 0.5 - n * v) <= 2);
      };
      release.push(() => { source.hasTile = original; });
    }
    const restore = () => {
      map.off('moveend', restore);
      for (const undo of release) undo();
      cancelCoverage = () => {};
    };
    map.on('moveend', restore);
    cancelCoverage = restore;
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const duration = () => (reduced.matches ? 0 : 480);
  let d: Direction = 'G',
    walk: Walk | null = null,
    closed = false;
  const frame = new ResizeObserver(() => {
    map.resize();
    syncViewport();
  });
  frame.observe(container);
  const fallback = () => {
    if (!closed) onFallback();
  };
  map.on('error', (event) => {
    if (event.error?.name === 'AbortError') return;
    // A missing overview tile must not take down the interactive map.
    if ('sourceId' in event && event.sourceId === overviewId) {
      if (map.getLayer(overviewId)) {
        cancelCoverage();
        map.removeLayer(overviewId);
        for (const layer of style.layers) {
          if (layer.minzoom === overviewZoom && map.getLayer(layer.id))
            map.setLayerZoomRange(layer.id, 8, layer.maxzoom ?? 24);
        }
      }
      return;
    }
    fallback();
  });
  map.getCanvas().addEventListener('webglcontextlost', fallback);
  // Immediate district jumps need no intermediate buffer. For sustained gestures
  // lower only the raster cost, then draw the final view at its original density.
  let releaseDensity = () => {};
  if (mobile && city && (map.getPixelRatio() > 1 || directLine)) {
    const density = map.getPixelRatio();
    let pending = 0;
    // setPixelRatio calls resize(), which stops gesture handlers if the
    // camera is not easing. Never resize inside a drag or pinch. Prepare
    // the buffer before MapLibre receives the first finger, then restore it
    // only once both the fingers and any inertia have stopped.
    const canvas = map.getCanvasContainer();
    let touching = false;
    function motionRatio() {
      if (planner) return tracing ? Math.min(density, directLine ? 0.6 : 0.72) : density;
      return map.getLayer('ortakoy-3d') || map.getLayer('district-grove') ? 1 : density;
    }
    function adjust() {
      pending = 0;
      if (closed || touching || (map.isMoving() && !map.isEasing())) return;
      const target = map.isEasing() && !directLine ? motionRatio() : density;
      if (map.getPixelRatio() !== target) map.setPixelRatio(target);
    }
    function queue() {
      if (!pending && !touching && !closed) pending = requestAnimationFrame(adjust);
    }
    function begin(e: TouchEvent) {
      if (e.touches.length !== 1 || touching || closed) return;
      touching = true;
      if (map.isMoving()) return;
      const target = motionRatio();
      if (map.getPixelRatio() !== target) map.setPixelRatio(target);
    }
    function end(e: TouchEvent) {
      if (e.touches.length) return;
      touching = false;
      queue();
    }
    const options = { capture: true, passive: true };
    canvas.addEventListener('touchstart', begin, options);
    canvas.addEventListener('touchend', end, options);
    canvas.addEventListener('touchcancel', end, options);
    map.on('movestart', queue);
    map.on('moveend', queue);
    releaseDensity = () => {
      if (pending) cancelAnimationFrame(pending);
      canvas.removeEventListener('touchstart', begin, true);
      canvas.removeEventListener('touchend', end, true);
      canvas.removeEventListener('touchcancel', end, true);
      map.off('movestart', queue);
      map.off('moveend', queue);
    };
  }
  map.on('move', onMove);
  map.on('resize', onMove);
  let didLoad = false,
    request = 0,
    detailsFailed = false;
  const pins = city ? placeOverlay(container, map, onPlace) : undefined;
  let groveView: Point[] | undefined;
  let filters: Filters = initialFilters;
  // A line has its own stops. Only add extra places explicitly enabled
  // during inspection, without repopulating every default city pin.
  let lineExtras: Filters | undefined;
  let lineStops: readonly { point: Point }[] | undefined;
  let duty: MapRow[] = [];
  function displayPoints(corners: Point[]) {
    const activeFilters = tracing ? lineExtras : filters;
    if (!activeFilters) return;
    if (planner?.following()) {
      pins?.display([]);
      return;
    }
    const rows = groves.visiblePlaces(corners);
    if (activeFilters.visible.includes('pharmacies')) rows.push(...duty);
    const c = map.getCenter();
    pins?.display(rows, activeFilters, !planner && inOrtakoy(c.lng, c.lat, map.getZoom()), d, lineStops);
  }
  function applyLabels() {
    for (const [id, cat] of [
      ['street-names', 'streets'],
      ['districts', 'districts'],
    ] as const) {
      const visibility = filters.visible.includes(cat) ? 'visible' : 'none';
      if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') ?? 'visible') !== visibility)
        map.setLayoutProperty(id, 'visibility', visibility);
    }
  }
  function screenCorners() {
    const { clientWidth: w, clientHeight: h } = surface;
    // A small overlap avoids empty edges while the next page is in flight.
    const pad = 56;
    return [
      [-pad, -pad],
      [w + pad, -pad],
      [w + pad, h + pad],
      [-pad, h + pad],
    ].map(([x, y]) => map.unproject([x, y]).toArray());
  }
  function sameView(previous: Point[], next: Point[]) {
    return previous.every(([x, y], i) => {
      const a = map.project([x, y]);
      const b = map.project(next[i]);
      return Math.abs(a.x - b.x) < 32 && Math.abs(a.y - b.y) < 32;
    });
  }

  let groveLayer: ReturnType<typeof import('./scene').districtLayer> | undefined;
  let patterned = false;
  if (compact) {
    // Install the window atlas before the first high-zoom tile is parsed.
    // Zooming out to an overview should not invalidate all building buckets.
    map.once('style.load', () => {
      if (closed) return;
      const blocks = map.getSource('blocks');
      if (blocks) blocks.reparseOverscaled = false;
      map.setPaintProperty('walls', 'fill-extrusion-pattern', facadePattern(map));
      patterned = true;
    });
  }
  const groves = treeStore();
  let loadingTrees: AbortController | undefined;
  function syncGrove(center: Point, detailed: boolean, token: number) {
    const enabled = detailed && map.getPitch() >= 4 && !inOrtakoy(center[0], center[1], map.getZoom());
    if (!compact && patterned !== enabled) {
      map.setPaintProperty('walls', 'fill-extrusion-pattern', enabled ? facadePattern(map) : null);
      patterned = enabled;
    }
    loadingTrees?.abort();
    loadingTrees = undefined;
    if (!enabled && groveLayer) {
      if (map.getLayer('district-grove')) map.removeLayer('district-grove');
      groveLayer = undefined;
    }
    if (!detailed) {
      if (groveView) pins?.display([]);
      groveView = undefined;
      groves.release();
      return;
    }
    const corners = screenCorners();
    if (groveView && sameView(groveView, corners) && enabled === !!groveLayer) {
      if (!map.isMoving()) displayPoints(corners);
      return;
    }
    const controller = new AbortController();
    loadingTrees = controller;
    void Promise.all([
      !enabled ? null : compact ? import('./street-trees') : import('./scene'),
      groves.localTrees(center, mobile, controller.signal, corners, enabled),
    ])
      .then(([scene, points]) => {
        if (closed || token !== request) return;
        if (scene) {
          if (groveLayer) groveLayer.relocate({ center, points });
          else {
            const layer = 'streetTrees' in scene
              ? scene.streetTrees({ center, points })
              : scene.districtLayer(mobile, true, { center, points });
            map.addLayer(layer, beforeRoute());
            groveLayer = layer;
          }
        }
        displayPoints(corners);
        groveView = corners;
      })
      .catch(() => {
        // A failed range must not disable windows, navigation or future attempts.
        if (closed || token !== request) return;
        if (map.getLayer('district-grove')) map.removeLayer('district-grove');
        groveLayer = undefined;
        groveView = undefined;
        groves.release();
        pins?.display([]);
      })
      .finally(() => {
        if (loadingTrees === controller) loadingTrees = undefined;
      });
  }
  // During a gesture refresh at most every 100 ms and only after consuming
  // the edge overlap. A final moveend and resize always reconcile the view.
  let lastViewCheck = 0;
  function refreshGrove() {
    if (closed || !groveView || loadingTrees || map.getZoom() < 15 || (tracing && map.isEasing())) return;
    const { lng, lat } = map.getCenter();
    if (!inOrtakoy(lng, lat, map.getZoom()) && detailDistrict(lng, lat))
      syncGrove([lng, lat], true, ++request);
  }
  map.on('move', () => {
    // Keep the existing instanced trees while dragging a service. Rebuild
    // the footprint on moveend instead of fetching new pages mid-gesture.
    if ((directLine && tracing) || !map.isMoving() || !groveView || performance.now() - lastViewCheck < 100) return;
    lastViewCheck = performance.now();
    refreshGrove();
  });
  map.on('resize', refreshGrove);

  function syncDetails() {
    if (!didLoad || closed || !city) return;
    const { lng, lat } = map.getCenter();
    const near = inOrtakoy(lng, lat, map.getZoom());
    onArea(near);
    const mode = map.getPitch() >= 4;
    const show = near && mode && map.getZoom() >= 15 && !detailsFailed;
    const active = !!map.getLayer('ortakoy-3d');
    const token = ++request;
    if (!show && active) map.removeLayer('ortakoy-3d');
    for (const layer of ['walls', 'roofs']) {
      const visibility = mode ? 'visible' : 'none';
      if ((map.getLayoutProperty(layer, 'visibility') ?? 'visible') !== visibility)
        map.setLayoutProperty(layer, 'visibility', visibility);
      if (!show && active) map.setFilter(layer, building);
    }
    const decorate =
      map.getZoom() >= 15 &&
      (near
        ? (!!planner || filters !== initialFilters) &&
          filters.visible.some((k) => k !== 'streets' && k !== 'districts')
        : !!detailDistrict(lng, lat));
    syncGrove([lng, lat], decorate, token);
    if (!show || active) return;
    // Leave the vector buildings visible until the optional illustration is ready.
    void import('./scene')
      .then(({ districtLayer }) => {
        if (closed || token !== request) return;
        map.addLayer(districtLayer(mobile, true), beforeRoute());
        for (const layer of ['walls', 'roofs']) map.setFilter(layer, outsideModel);
      })
      .catch(() => {
        detailsFailed = true;
      });
  }
  map.on('pitchend', () => {
    const flat = map.getPitch() < 4;
    if (compact && map.getLayer('ground')?.maxzoom !== (flat ? 24 : 14.8))
      map.setLayerZoomRange('ground', 14, flat ? 24 : 14.8);
    onTilt(!flat);
    if (!city && map.getLayer('bridge'))
      map.setLayoutProperty('bridge', 'visibility', flat ? 'visible' : 'none');
  });
  map.on('dragstart', () => {
    if (!tracing) onUserMove();
  });
  map.on('moveend', () => {
    if (city) {
      syncDetails();
      return;
    }
    const at = map.getCenter(),
      lng = Math.max(29.0189, Math.min(29.0358, at.lng)),
      lat = Math.max(41.0453, Math.min(41.055, at.lat));
    if (Math.abs(lng - at.lng) + Math.abs(lat - at.lat) > 0.000001)
      map.easeTo({ center: [lng, lat], duration: duration() });
  });
  // The route planner has its own journey source. Only allocate the
  // demonstration line and its four layers when opening a stop service.
  function addServiceLayers() {
    map.addSource('line22', {
      type: 'geojson',
      data: planner ? { type: 'FeatureCollection', features: [] } : lines(d, walk),
      // Keep sub-pixel geometry precision at street zoom without tiling
      // the entire line at every intermediate street-level zoom.
      tolerance: compact ? 0.09 : planner ? 0.375 : 0,
      maxzoom: compact ? 13 : 19,
      // The widest route halo is 11 px. Keep a full stroke on either
      // side of a tile boundary without duplicating 128 px of the line.
      ...(directLine ? { buffer: 16 } : {}),
    });
    for (const type of ['bus', 'walk'])
      for (const halo of [true, false]) {
        map.addLayer({
          id: type + (halo ? '-border' : ''),
          type: 'line',
          source: 'line22',
          filter: ['==', 'kind', type],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': type === 'walk' ? (halo ? 8 : 4.5) : halo ? 11 : 6.8,
            'line-color': halo ? '#fffcf4' : type === 'bus' ? '#ff6716' : '#1352c1',
            ...(type === 'walk' && !halo ? { 'line-dasharray': [0.18, 2.1] } : {}),
          },
        });
      }
  }
  function beforeRoute() {
    if (map.getLayer('bus-border')) return 'bus-border';
    return map.getLayer('journey-false-true-solid') ? 'journey-false-true-solid' : undefined;
  }
  map.once('load', () => {
    if (closed) return;
    try {
      if (!city) {
        map.setLayoutProperty('bridge', 'visibility', 'none');
        void import('./scene')
          .then(({ districtLayer }) => {
            if (!closed) map.addLayer(districtLayer(), 'bus-border');
          })
          .catch(fallback);
      }
      if (!planner) addServiceLayers();
      didLoad = true;
      syncDetails();
      planner?.ready(map);
      onLoad();
      onMove();
    } catch {
      fallback();
    }
  });
  return {
    trace(path, approximate, redraw, stops) {
      if (!city || !didLoad || closed) return;
      if (planner && !map.getSource('line22')) addServiceLayers();
      const source = map.getSource<GeoJSONSource>('line22');
      if (!source) return;
      pins?.display([]);
      tracing = true;
      if (planner) lineStops = stops;
      // Allow space below southern terminals for the itinerary card. The
      // original city limit clips long lines such as 500T in portrait.
      map.setMaxBounds([[cityBounds[0][0], 39.6], [cityBounds[1][0], 42.3]]);
      source.setData({ type: 'FeatureCollection', features: [strokes(path, 'bus')] });
      map.setPaintProperty('bus', 'line-color', '#1561b9');
      map.setPaintProperty('bus', 'line-width', 5.5);
      if (approximate) map.setPaintProperty('bus', 'line-dasharray', [1, 1.5]);
      map.on('move', redraw);
      map.on('moveend', redraw);
      map.on('resize', redraw);
      return () => {
        if (closed) return;
        cancelCoverage();
        tracing = false;
        lineExtras = undefined;
        lineStops = undefined;
        pins?.display([]);
        warming?.abort();
        map.off('move', redraw);
        map.off('moveend', redraw);
        map.off('resize', redraw);
        map.setMaxBounds(cityBounds);
        source.setData(planner ? { type: 'FeatureCollection', features: [] } : lines(d, walk));
        map.setPaintProperty('bus', 'line-color', '#ff6716');
        map.setPaintProperty('bus', 'line-width', 6.8);
        if (approximate) map.setPaintProperty('bus', 'line-dasharray', null);
        if (groveView) displayPoints(screenCorners());
      };
    },
    primeStops(points) {
      if (!directLine || closed || !tracing || map.getZoom() >= 14 ||
          (navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData)
        return () => {};
      const controller = new AbortController();
      const timer = setTimeout(() => {
        if (!closed && tracing && map.getZoom() < 14) warmStopTiles(points, controller.signal);
      }, 550);
      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    },
    overview(points, panelTop) {
      if (closed || !points.length) return;
      const w = container.clientWidth,
        h = container.clientHeight;
      const side = w > 750 && h > 460,
        narrow = h <= 460;
      // Frame the line above the expanded stop list on portrait screens.
      const top = narrow ? 55 : 104;
      const bottom = !side && !narrow && panelTop
        ? Math.min(h - top - 100, h - panelTop + 24)
        : (narrow ? 120 : side ? 64 : 214) + (planner && !side ? 70 : 0);
      const left = side ? 385 : 42,
        right = w > 360 ? 78 : 55;
      const xs = points.map((p) => p[0]),
        ys = points.map((p) => p[1]);
      const fit = map.cameraForBounds(
        [
          [Math.min(...xs), Math.min(...ys)],
          [Math.max(...xs), Math.max(...ys)],
        ],
        {
          padding: { top, left, right, bottom },
          maxZoom: 16,
          bearing: 0,
        },
      );
      if (fit?.zoom === undefined) return;
      const pitch = map.getPitch() < 4 ? 0 : 28;
      const initialFit = directLine && map.getZoom() <= 10;
      const center: Point = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      if (directLine && tracing && !initialFit && fit.zoom < overviewZoom && !reduced.matches) {
        map.stop();
        constrainFlight(center, true);
      }
      map.easeTo({
        center,
        offset: [(left - right) / 2, (top - bottom) / 2],
        zoom: Math.max(8, fit.zoom - (pitch ? 0.23 : 0.08)),
        bearing: 0,
        pitch,
        duration: initialFit ? 0 : duration(),
      });
    },
    layers(next, pharmacies) {
      if (!city || closed) return;
      if (planner && tracing) {
        const visible = next.visible.filter(key =>
          key !== 'streets' && key !== 'districts' &&
          (!filters.visible.includes(key) || lineExtras?.visible.includes(key)),
        );
        if (!visible.length && lineExtras) pins?.display([]);
        lineExtras = visible.length ? { ...next, visible } : undefined;
      }
      filters = next;
      duty = pharmacies;
      if (!didLoad) return;
      applyLabels();
      const c = map.getCenter();
      if (inOrtakoy(c.lng, c.lat, map.getZoom())) syncDetails();
      else if (groveView) displayPoints(screenCorners());
    },
    visit(center, zoom) {
      const pitch = map.getPitch() < 4 ? 0 : 47;
      const prime = mobile && city && didLoad && !closed && zoom >= 15 && getVersion() === '5.24.1';
      const distant = prime && map.getCenter().distanceTo(LngLat.convert(center)) > 3000;
      const previousPattern = patterned;
      map.jumpTo({ center, zoom, bearing: 0, pitch });
      // A pattern change queues a full reparse. For a non-overlapping jump
      // let this pinned engine retire the old mesh in the same style update.
      // Otherwise resume() schedules the destination before reload() repeats it.
      const changes = map.style?._updatedSources;
      if (distant && previousPattern !== patterned && changes?.blocks === 'reload')
        changes.blocks = 'clear';
      // In the pinned engine the next paint would only start fetching these
      // tiles. Update coverage now and leave the actual draw on its normal frame.
      // Skip overview jumps, which change the active layer set.
      if (prime) map.style?._updateSources?.(map.transform);
    },
    project: (p) => map.project(p),
    projectPins(pins) {
      const tr = map.transform as typeof map.transform & { mercatorMatrix?: ArrayLike<number> };
      if (tr.mercatorMatrix?.length === 16 && !map.terrain) {
        projectPins(pins, tr.mercatorMatrix, tr.width, tr.height);
      } else {
        for (const pin of pins) Object.assign(pin, map.project(pin.point));
      }
    },
    show(direction, walking) {
      d = direction;
      walk = walking;
      if (!tracing) map.getSource<GeoJSONSource>('line22')?.setData(lines(d, walk));
    },
    zoomLevel: () => map.getZoom(),
    animating: () => map.isEasing(),
    zoom: (change) => map.zoomTo(map.getZoom() + change, { duration: duration() }),
    focus(center, zoom, stopBoard) {
      warming?.abort();
      if (compact && tracing && stopBoard && zoom && zoom >= 16 && map.getZoom() < 14 && !reduced.matches) {
        warming = new AbortController();
        warmStopTiles([center], warming.signal);
      }
      // Keep the tapped platform in the uncovered part of the map.
      const w = container.clientWidth,
        h = container.clientHeight;
      const offset: Point = !stopBoard
        ? [0, 0]
        : w > 700
          ? [120, 0]
          : h <= 565
            ? [w / 2 - 42, -20]
            : [0, -Math.min(192, h * 0.21)];
      const target = planner && !tracing && !stopBoard ? planner.offset() : offset;
      if (directLine && tracing && stopBoard && zoom === 16.7 && !reduced.matches) {
        if (map.isEasing()) map.stop();
        constrainFlight(center);
      }
      map.easeTo({
        center,
        offset: target,
        zoom: zoom ?? Math.max(map.getZoom(), 16.8),
        duration: duration(),
      });
    },
    fit(points) {
      if (!points.length) return;
      const w = container.clientWidth,
        h = container.clientHeight;
      // Fit the corridor itself (not the corners of its lat/lon rectangle).
      const portrait = h > w * 1.13,
        shallow = h < 550;
      const bearing = portrait ? 36 : w > h * 1.65 ? -24 : 0;
      const pitch = map.getPitch() < 4 ? 0 : walk ? 28 : 38;
      const cos = Math.cos((bearing * Math.PI) / 180),
        sin = Math.sin((bearing * Math.PI) / 180);
      const coords = points.map(([x, y]) => {
        const east = (x - 29.03024) * 84000,
          south = (41.049361 - y) * 111070;
        return [east * cos + south * sin, -east * sin + south * cos];
      });
      const range = (i: number) => {
        const v = coords.map((p) => p[i]);
        return [Math.min(...v), Math.max(...v)];
      };
      const [x0, x1] = range(0),
        [y0, y1] = range(1);
      const x = (x0 + x1) / 2,
        y = (y0 + y1) / 2;
      const top = shallow ? 72 : 115,
        bottom = shallow ? 158 : walk ? 284 : 260;
      const ratio = Math.min(
        Math.max(w - 138, w * 0.58) / Math.max(1, x1 - x0),
        Math.max(h - top - bottom, h * 0.33) / (Math.max(1, y1 - y0) * Math.cos((pitch * Math.PI) / 180)),
      );
      map.easeTo({
        center: [29.03024 + (x * cos - y * sin) / 84000, 41.049361 - (x * sin + y * cos) / 111070],
        offset: [0, (top - bottom) / 2],
        zoom: Math.min(17.4, Math.log2(59100 * ratio * 0.9)),
        bearing,
        pitch,
        duration: duration(),
      });
    },
    reset: () =>
      map.easeTo({
        ...home(),
        ...(planner ? { center: planner.center, bearing: 0, zoom: 16.7 } : {}),
        pitch: map.getPitch() < 4 ? 0 : 47,
        duration:
          city && !inOrtakoy(map.getCenter().lng, map.getCenter().lat, map.getZoom()) ? 0 : duration(),
      }),
    rotate: () => map.rotateTo(map.getBearing() + 45, { duration: duration() }),
    tilt: (enabled) => map.easeTo({ pitch: enabled ? 48 : 0, duration: duration() }),
    destroy() {
      closed = true;
      cancelCoverage();
      releaseDensity();
      warming?.abort();
      loadingTrees?.abort();
      groves.clear();
      pins?.destroy();
      frame.disconnect();
      map.getCanvas().removeEventListener('webglcontextlost', fallback);
      map.remove();
      if (city) surface.remove();
    },
  };
}
