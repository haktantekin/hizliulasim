import type { MovingPin } from './line-symbols';
import type { ServiceEngine } from './ServiceMap';
import type { Point } from './engine-types';
import { inOrtakoy } from './istanbul';
import { anchor, approach, geographic, lens, panFrame, world, type View } from './line-camera';
import { lineScene } from './line-scene';

// Direct mobile lines need a camera, one polyline and a small set of city
// tiles. The full planner still owns navigation, place filters and landmarks.
export function lineEngine(
  node: HTMLElement,
  tilted: boolean,
  save: (p: Point, z: number) => void,
  fallback: () => void,
) {
  let width = node.clientWidth,
    height = node.clientHeight;
  let state: View = { x: 209 / 360, y: 0.375, zoom: 9, pitch: tilted ? (28 * Math.PI) / 180 : 0, angle: 0 };
  let view = lens(state, width, height);
  let frame = 0,
    dead = false,
    first = true;
  let motion: ((now: number) => void) | undefined;
  let pins = () => {};
  let atRest: MovingPin[] = [];
  let crossing = false;
  let drawing = false;
  let paused = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const schedule = () => {
    if (!dead && !frame) frame = requestAnimationFrame(render);
  };
  const scene = lineScene(node, schedule, fallback);
  function render() {
    frame = 0;
    if (dead) return;
    try {
      flushDrag(true);
      // A busy WebView can deliver a vsync stamp from before the tap.
      // Start and advance the flight on the same monotonic clock as input,
      // so time spent waiting for the first callback cannot skip its start.
      motion?.(performance.now());
      scene.draw(view, (!!motion && !paused) || gestures.size > 0);
      drawing = true;
      pins();
      drawing = false;
    } catch {
      fallback();
    }
  }
  function update(next: View) {
    state = next;
    view = lens(state, width, height);
  }
  function settle() {
    const p = geographic([state.x, state.y]);
    save(p, state.zoom);
    if (inOrtakoy(...p, state.zoom)) fallback();
  }
  function move(next: View, immediate = false, point?: Point) {
    if (dead || !width || !height) return;
    motion = undefined;
    paused = false;
    crossing = false;
    const target = lens(next, width, height);
    const pending = scene.load(target);
    function complete() {
      paused = false;
      motion = undefined;
      crossing = false;
      update(next);
      pending.commit();
      settle();
    }
    if (immediate) {
      complete();
      schedule();
      return;
    }
    const far = Math.hypot(next.x - state.x, next.y - state.y) * view.scale > width;
    const street = next.zoom >= 14.8;
    const guard = street && (far || state.zoom < 14.8);
    // Keep the selected stop above the itinerary, even while only the
    // overview is available. Once the ground is ready, continue the zoom.
    const overview = { ...next, zoom: 10.8 };
    const preview = point ? anchor(overview, world(point), width, height, 0, -focusOffset()) : overview;
    const step = approach(state, next, width, guard ? preview : undefined, reduced.matches);
    crossing = far && street && state.zoom >= 15;
    motion = (now) => {
      const result = step(now, pending.roads());
      if (result.done) {
        complete();
        return;
      }
      update(result.view);
      paused = result.pause;
      if (paused) crossing = false;
      else schedule();
    };
    // A stalled connection should still leave an interactive neighbourhood
    // map. The next move cancels both the wait and any stale response.
    const active = motion;
    if (guard) {
      const timer = setTimeout(() => {
        if (!dead && motion === active && paused) move(state, true);
      }, 12000);
      pending.onCancel(() => clearTimeout(timer));
    }
    pending.begin();
    schedule();
  }
  function focusOffset() {
    return Math.min(192, height * 0.21);
  }
  function stopView(point: Point, zoom: number) {
    return anchored({ ...state, zoom }, world(point), 0, -focusOffset());
  }
  function anchored(next: View, point: Point, x: number, y: number) {
    next.zoom = Math.max(8, Math.min(19.25, next.zoom));
    return anchor(next, point, width, height, x, y);
  }
  function zoom(change: number, x = 0, y = 0) {
    const [u, v] = view.offset(x, y);
    move(anchored({ ...state, zoom: state.zoom + change }, [state.x + u, state.y + v], x, y));
  }
  const gestures = new Map<number, Point>();
  const canvas = scene.canvas;
  let start: ReturnType<typeof gesture> | undefined;
  let lastTap = 0;
  let lastFetch = 0;
  let loaded = view;
  function gesture() {
    const [a, b] = gestures.values();
    const x = b ? (a[0] + b[0]) / 2 : a[0],
      y = b ? (a[1] + b[1]) / 2 : a[1];
    const [dx, dy] = view.offset(x, y);
    const point: Point = [state.x + dx, state.y + dy];
    return {
      x,
      y,
      point,
      view: state,
      distance: b ? Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) : 1,
      angle: b ? Math.atan2(b[1] - a[1], b[0] - a[0]) : 0,
      time: performance.now(),
    };
  }
  let dragBounds: DOMRect | undefined;
  let dragPending = false;
  let finishPan = false;
  const [west, north] = world([27.87, 42.3]);
  const [east, south] = world([30.04, 39.6]);
  function relative(e: MouseEvent): Point {
    const r = dragBounds ?? canvas.getBoundingClientRect();
    return [e.clientX - r.left - width / 2, e.clientY - r.top - height / 2];
  }
  function down(e: PointerEvent) {
    if (gestures.size >= 2) return;
    flushDrag();
    dragBounds = canvas.getBoundingClientRect();
    canvas.setPointerCapture(e.pointerId);
    motion = undefined;
    paused = false;
    crossing = false;
    scene.cancel();
    gestures.set(e.pointerId, relative(e));
    start = gesture();
    loaded = view;
    if (gestures.size === 2) lastTap = 0;
  }
  function drag(e: PointerEvent) {
    if (!gestures.has(e.pointerId) || !start) return;
    gestures.set(e.pointerId, relative(e));
    dragPending = true;
    schedule();
  }
  // Touch screens can deliver more samples than the display can present.
  // Only build the lens for the last sample, flushing before finger changes.
  function flushDrag(interpolate = false) {
    if ((!dragPending && !finishPan) || !start) return;
    const smooth = interpolate && dragPending && !reduced.matches;
    dragPending = finishPan = false;
    let next: View;
    if (gestures.size === 1) {
      const [finger] = gestures.values();
      const frame = panFrame(view, start.point, finger[0], finger[1], smooth);
      next = { ...start.view, x: frame.x, y: frame.y };
      if (frame.pending) {
        finishPan = true;
        schedule();
      }
    } else {
      const g = gesture();
      next = anchored(
        {
          ...start.view,
          zoom: start.view.zoom + Math.log2(g.distance / start.distance),
          angle: start.view.angle + g.angle - start.angle,
        },
        start.point,
        g.x,
        g.y,
      );
    }
    if (next.x >= west && next.x <= east && next.y >= north && next.y <= south) update(next);
    // Cover a long continuous swipe without fetching or decoding every
    // intermediate pixel. Always reconcile the final footprint on release.
    const elapsed = performance.now() - lastFetch;
    const shift = Math.hypot(view.x - loaded.x, view.y - loaded.y) * view.scale;
    if (
      elapsed > 180 &&
      view.zoom >= 11 &&
      (shift > width * 0.45 || Math.abs(view.zoom - loaded.zoom) > 0.6)
    ) {
      loaded = view;
      lastFetch = performance.now();
      scene.load(view, true).commit();
    }
  }
  function up(e: PointerEvent) {
    if (!start || !gestures.has(e.pointerId)) return;
    flushDrag();
    gestures.delete(e.pointerId);
    if (gestures.size) {
      start = gesture();
      start.time = 0;
      return;
    }
    const [x, y] = relative(e);
    const now = performance.now();
    const tap = e.type === 'pointerup' && now - start.time < 280 && Math.hypot(x - start.x, y - start.y) < 6;
    start = undefined;
    dragBounds = undefined;
    if (tap && lastTap && now - lastTap < 330) {
      lastTap = 0;
      zoom(1, x, y);
      return;
    }
    lastTap = tap ? now : 0;
    move(state, true);
  }
  const events = new AbortController();
  const options = { signal: events.signal };
  canvas.addEventListener('webglcontextlost', fallback, options);
  // The accessible markers live on a sibling surface. Keep taps on the
  // button, but transfer a real drag to the canvas even over a stop label.
  const area = node.parentElement;
  const touches = new Map<number, PointerEvent>();
  area?.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    const pin = e.target.closest('.hu22-trace button');
    if (!pin) return;
    pin.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, e);
  }, options);
  area?.addEventListener('pointermove', (e) => {
    const initial = touches.get(e.pointerId);
    if (!initial || Math.hypot(e.clientX - initial.clientX, e.clientY - initial.clientY) < 5) return;
    touches.delete(e.pointerId);
    down(initial);
    drag(e);
  }, options);
  const forget = (e: PointerEvent) => { touches.delete(e.pointerId); };
  area?.addEventListener('pointerup', forget, options);
  area?.addEventListener('pointercancel', forget, options);
  area?.addEventListener('lostpointercapture', forget, options);
  canvas.addEventListener('pointerdown', down, options);
  canvas.addEventListener('pointermove', drag, options);
  canvas.addEventListener('pointerup', up, options);
  canvas.addEventListener('pointercancel', up, options);
  canvas.addEventListener('lostpointercapture', up, options);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom(e.deltaY > 0 ? -0.6 : 0.6, ...relative(e));
    },
    { ...options, passive: false },
  );
  const resize = new ResizeObserver(() => {
    if (
      !node.clientWidth ||
      !node.clientHeight ||
      (width === node.clientWidth && height === node.clientHeight)
    )
      return;
    width = node.clientWidth;
    height = node.clientHeight;
    dragBounds = undefined;
    move(state, true);
  });
  resize.observe(node);
  // The street-level marker layer is hidden between neighbourhoods.
  // Avoid projecting the entire line and walking the atlas while hidden.
  const hideStreetPins = () => crossing && state.zoom < 14.5;
  const engine: ServiceEngine = {
    // During a district hop no intermediate area is selectable. Keep the
    // two detailed marker sets instead of mounting and immediately discarding
    // city clusters on each flight. Restore them on finish or touch interrupt.
    zoomLevel: () => (crossing ? Math.max(15, state.zoom) : state.zoom),
    animating: () => !!motion && !paused,
    movingPins(list, bottom) {
      if ((!motion || paused) && !gestures.size) {
        atRest = list;
        return false;
      }
      if (drawing && !hideStreetPins()) scene.symbols(list, width, height, bottom);
      return true;
    },
    project: (p) => view.project(...world(p)),
    projectPins(list) {
      if (hideStreetPins()) return;
      for (const item of list) view.project(item.u, item.v, item);
    },
    trace(path, dashed, redraw) {
      scene.trace(path, dashed);
      pins = redraw;
      return () => {
        pins = () => {};
        atRest = [];
      };
    },
    overview(path, top) {
      if (!path.length) return;
      const [x, y] = world(path[0]);
      let west = x,
        east = x,
        north = y,
        south = y;
      for (const p of path) {
        const [u, v] = world(p);
        west = Math.min(west, u);
        east = Math.max(east, u);
        north = Math.min(north, v);
        south = Math.max(south, v);
      }
      const bottom = top ? Math.max(180, top - 22) : height - 284;
      const w = Math.max(100, width - 122),
        h = Math.max(100, bottom - 100);
      const z = Math.min(16, Math.log2(Math.min(w / (east - west), h / (south - north)) / 512) - 0.23);
      const next = anchored(
        { ...state, angle: 0, zoom: z },
        [(west + east) / 2, (north + south) / 2],
        -18,
        (100 + bottom - height) / 2,
      );
      move(next, first);
      first = false;
    },
    primeStops(points) {
      const network = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
      if (dead || network?.saveData || !width || !height) return () => {};
      return scene.prime(points.slice(0, 3).map((p) => lens(stopView(p, 16.7), width, height)), () => atRest);
    },
    focus(p, zoom = 16.7) {
      move(stopView(p, zoom), false, p);
    },
  };
  return {
    engine,
    zoom,
    visibility: scene.visibility,
    tilt(enabled: boolean) {
      if (enabled !== (state.pitch !== 0)) move({ ...state, pitch: enabled ? (Math.PI * 48) / 180 : 0 });
    },
    destroy() {
      dead = true;
      motion = undefined;
      events.abort();
      resize.disconnect();
      cancelAnimationFrame(frame);
      scene.destroy();
    },
  };
}
