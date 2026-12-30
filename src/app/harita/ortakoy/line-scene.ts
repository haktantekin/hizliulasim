import { geometryBudget, recentGeometry } from './line-reuse';
import { isLowMemoryPhone, stageLineDetails } from '@/components/transit/map-device';
import { afterPaint, arrivalGate } from './line-detail';
import { FetchSource, PMTiles, SharedPromiseCache } from 'pmtiles';
import { unpackPage, unpackTile } from './line-archive';
import { cacheArchive } from './archive-cache';
import { stopWarmup } from './line-warm';
import { treeStore } from './groves';
import { districts } from './istanbul';
import { geographic, world, footprint, visibleCell, type Lens, type Cell } from './line-camera';
import { lineGL, type Mesh } from './line-gl';
import { Batch, stride, tileMesh, treeMesh, type Label } from './line-mesh';
import type { MovingPin } from './line-symbols';
import type { Point } from './engine-types';

type Tile = { cell: Cell; mesh: Mesh; labels: Label[] };
const districtLabels = Object.entries(districts).map(([name, p]) => ({ name, p: world(p) }));
function metres(y: number) {
  return 40075016.686 / Math.cosh((1 - 2 * y) * Math.PI);
}

export function lineScene(container: HTMLElement, refresh: () => void, fail: () => void) {
  const staged = stageLineDetails(navigator);
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
  container.append(canvas);
  const gpu = lineGL(canvas, refresh, fail);
  let scratch: Batch | undefined;
  const trees = treeStore(undefined, 16, unpackPage);
  const archives = new Map<boolean, PMTiles>();
  function reader(blocks: boolean) {
    let source = archives.get(blocks);
    if (!source) {
      const name = blocks ? 'buildings' : 'base';
      const file = new FetchSource(location.origin + '/harita-data/istanbul-' + name + '.pmtiles');
      source = new PMTiles(
        cacheArchive(file, 768 * 1024, 100),
        new SharedPromiseCache(24, undefined, unpackTile),
        unpackTile,
      );
      archives.set(blocks, source);
    }
    return source;
  }
  const warmup = stopWarmup(async (cell, signal) => {
    const archive = reader(cell.blocks);
    return (await archive.getZxy(cell.z, cell.x, cell.y, signal))?.data;
  });
  let stopPrime: (() => void) | undefined;
  let waitingPrime: (() => void) | undefined;
  function prime(views: Lens[], pins: () => MovingPin[]) {
    stopPrime?.();
    const cells = views.flatMap(footprint);
    let stop: (() => void) | undefined;
    const start = () => {
      waitingPrime = undefined;
      if (staged) gpu.prepareSymbols(pins());
      stop = warmup.prime(cells.filter((cell) => !tiles.has(cell.key) && !recentlyDrawn.has(cell.key)));
    };
    const timer = setTimeout(() => {
      // Never compete with the active destination for bandwidth.
      if (settled) start();
      else waitingPrime = start;
    }, 450);
    const close = () => {
      clearTimeout(timer);
      stop?.();
      if (waitingPrime === start) waitingPrime = undefined;
      if (stopPrime === close) stopPrime = undefined;
    };
    stopPrime = close;
    return close;
  }
  let idle: ReturnType<typeof setTimeout> | undefined;
  const tiles = new Map<string, Tile>();
  // On very small phones keep a short-lived street buffer instead of
  // copying its bytes to JS only to upload them again on the next tap.
  const reuseRoads = isLowMemoryPhone(navigator);
  type Packed = { data: Uint8Array<ArrayBuffer>; labels: Label[] };
  const recentlyDrawn = recentGeometry<Packed | Tile>((item) => {
    if ('mesh' in item) gpu.release(item.mesh);
  });
  let expireRoads: ReturnType<typeof setTimeout> | undefined;
  let line: Mesh | undefined,
    grove: Mesh | undefined,
    approximate = false;
  let requested: AbortController | undefined;
  let settled: Lens | undefined;
  let streets = true,
    places = true;
  const labels = document.createElement('div');
  labels.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
  container.append(labels);
  const textSlots: HTMLSpanElement[] = [];
  function labelView(view: Lens) {
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    const used = new Set<string>();
    const panel = container.parentElement?.querySelector<HTMLElement>('.hu22-itinerary');
    // Only skip the permanently covered part when the list is expanded.
    const bottom = Math.max(panel?.offsetTop || view.height, view.height - 205);
    function display(name: string, u: number, v: number, direction: number, district: boolean) {
      if (used.has(name) || boxes.length >= 14) return;
      const { x, y } = view.project(u, v);
      if (x < 12 || y < 58 || x > view.width - 12 || y > bottom - 12) return;
      let a = direction + view.angle;
      a = Math.atan2(Math.sin(a) * view.cos, Math.cos(a));
      if (Math.abs(a) > Math.PI / 2) a += Math.PI;
      const extent = name.length * 3.4;
      const w = Math.abs(Math.cos(a)) * extent + 10,
        h = Math.abs(Math.sin(a)) * extent + 10;
      if (boxes.some((b) => Math.abs(x - b.x) < w + b.w && Math.abs(y - b.y) < h + b.h)) return;
      used.add(name);
      boxes.push({ x, y, w, h });
      const slot = boxes.length - 1;
      const el = (textSlots[slot] ??= document.createElement('span'));
      el.hidden = false;
      el.textContent = name;
      el.style.cssText =
        'position:absolute;will-change:transform;font:500 12px sans-serif;white-space:nowrap;color:#775849;text-shadow:0 0 2px white,0 0 3px white,1px 1px 1px white';
      if (district) el.style.fontWeight = '600';
      el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%) rotate(' + a + 'rad)';
      if (!el.parentElement) labels.append(el);
    }
    if (places && view.zoom < 16)
      for (const { name, p } of districtLabels) display(name, p[0], p[1], -view.angle, true);
    if (streets && view.zoom >= 14)
      for (const { mesh, labels } of tiles.values())
        for (const l of labels) {
          if (l.length * view.scale * mesh.unit < l.name.length * 3) continue;
          display(l.name, mesh.x + l.x * mesh.unit, mesh.y + l.y * mesh.unit, l.angle, false);
        }
    for (let i = boxes.length; i < textSlots.length; i++) textSlots[i].hidden = true;
  }
  function cancel() {
    clearTimeout(idle);
    clearTimeout(expireRoads);
    requested?.abort();
    requested = undefined;
    settled = undefined;
    labels.hidden = true;
  }
  let displayed = new Set<string>();
  // Keep the origin available for the moving camera, but release its GPU
  // storage as soon as it no longer intersects the destination viewport.
  function retire(keep: Set<string>, retainOrigin = false) {
    for (const [key, tile] of tiles)
      if (!keep.has(key) && !(retainOrigin && displayed.has(key))) {
        tiles.delete(key);
        if (reuseRoads && !tile.cell.blocks && keep.size && displayed.has(key)) {
          recentlyDrawn.put(key, tile, tile.mesh.count * stride);
        } else gpu.release(tile.mesh);
      }
    if (!retainOrigin) {
      gpu.release(grove);
      grove = undefined;
      displayed = keep;
    }
  }
  function load(view: Lens, dragging = false) {
    cancel();
    const controller = (requested = new AbortController());
    const { signal } = controller;
    const cells = footprint(view);
    const wanted = new Set(cells.map((c) => c.key));
    const gate = staged && !dragging && view.zoom >= 14.8 ? arrivalGate(signal) : undefined;
    if (!cells.length) recentlyDrawn.clear();
    // Keep at most the last committed viewport and the new one, including
    // when a second tap interrupts a partially decoded destination.
    retire(wanted, true);
    let started = false;
    let arrived = false;
    let ground = false;
    let detailed = false;
    let swapped = false;
    let nextGrove: Mesh | undefined;
    function present() {
      if (!arrived || !ground || signal.aborted) return;
      if (!swapped) {
        retire(wanted);
        swapped = true;
      }
      if (detailed) {
        grove = nextGrove;
        nextGrove = undefined;
        settled = view;
        if (reuseRoads && wanted.size) expireRoads = setTimeout(recentlyDrawn.clear, 8_000);
        waitingPrime?.();
        if (!cells.length) {
          idle = setTimeout(() => {
            if (signal.aborted || settled !== view) return;
            trees.release();
            scratch = undefined;
            if (!staged) gpu.idle();
            // A quick return from "Tüm hat" should not pay for the PMTiles
            // directories again. No street VAOs or decoded trees survive.
            idle = setTimeout(() => {
              if (signal.aborted || settled !== view || stopPrime) return;
              if (staged) gpu.idle();
              archives.clear();
              trees.clear();
            }, 30_000);
          }, 1400);
        }
        labelView(view);
        labels.hidden = false;
      }
      refresh();
    }
    signal.addEventListener('abort', () => {
      gpu.release(nextGrove);
      nextGrove = undefined;
    }, { once: true });

    // Share one scratch batch. Issue the road reads first and publish the
    // ground independently of buildings and the tree archive.
    async function layer(blocks: boolean) {
      const jobs = cells.filter((cell) => cell.blocks === blocks && !tiles.has(cell.key)).map(async (cell) => {
        const hit = recentlyDrawn.take(cell.key);
        if (hit && 'mesh' in hit) {
          // Restore ownership before any await so an interrupted flight
          // can retire this tile normally, even before the roads commit.
          tiles.set(cell.key, hit);
          return { cell, data: undefined };
        }
        if (hit) {
          recentlyDrawn.put(cell.key, hit, hit.data.length);
          return { cell, hit };
        }
        try {
          const data = await warmup.demand(cell, signal);
          return { cell, data };
        } catch (error) {
          return { cell, error };
        }
      });
      // Get the bytes on the wire as soon as roads are available. Defer
      // triangulation and GPU uploads until the last camera frame is shown.
      if (gate && blocks) {
        await gate.ready;
        if (signal.aborted) return;
        await afterPaint(signal);
        if (signal.aborted) return;
      }
      // Start IO immediately. A hot tile can resolve in the tap microtask;
      // on small phones let the first camera frame paint before meshing it.
      // Restored GPU buffers have no data to decode and bypass this wait.
      let firstPaint = gate && reuseRoads && !blocks && !arrived && jobs.length ? afterPaint(signal) : null;
      let start = performance.now();
      for (const job of jobs) {
        const result = await job;
        if (signal.aborted) return;
        if ('error' in result) throw result.error;
        const { cell, data, hit } = result;
        if (!data && !hit) continue;
        if (firstPaint) {
          await firstPaint;
          if (signal.aborted) return;
          firstPaint = null;
          start = performance.now();
        }
        const n = 2 ** cell.z,
          x = cell.x / n,
          y = cell.y / n,
          unit = 1 / metres(y + 0.5 / n);
        if (hit) {
          tiles.set(cell.key, { cell, mesh: gpu.packed(hit.data, { x, y, unit }), labels: hit.labels });
        } else if (data) {
          const names = tileMesh((scratch ??= new Batch()), cell, data, 1 / (unit * n));
          if ((!reuseRoads || blocks) && scratch.size) {
            const bytes = scratch.view();
            if (bytes.length <= geometryBudget)
              recentlyDrawn.put(cell.key, { labels: names, data: bytes.slice() }, bytes.length);
          }
          result.data = undefined;
          if (scratch.size)
            tiles.set(cell.key, { cell, mesh: gpu.mesh(scratch, { x, y, unit }), labels: names });
        }
        if (performance.now() - start >= (staged ? 2 : 3)) {
          if (arrived) refresh();
          if (staged && blocks) await afterPaint(signal);
          else await new Promise<void>((resolve) => setTimeout(resolve, 0));
          if (signal.aborted) return;
          start = performance.now();
        }
      }
    }
    async function prepare() {
      await layer(false);
      if (signal.aborted) return;
      ground = true;
      present();
      if (!arrived) refresh();
      // Yield to the road pass before triangulating roofs.
      // Continuous drags reconcile the final footprint in pointerup.
      if (staged && dragging) return;
      if (view.zoom >= 14.8) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return;
        const corners = view.corners(22).map(geographic);
        const center = geographic([view.x, view.y]);
        const showTrees = view.pitch && view.zoom >= 15;
        const readTrees = () => trees.localTrees(center, true, signal, corners).catch(() => []);
        if (!showTrees) trees.release();
        const earlyTrees = showTrees && !staged ? readTrees() : null;
        await layer(true);
        if (signal.aborted) return;
        if (arrived) refresh();
        // Publish roofs before expanding the tree models. Only the current
        // viewport can spend time on the tree archive or consume the batch.
        if (staged && showTrees) await afterPaint(signal);
        if (signal.aborted) return;
        const points = showTrees ? await (earlyTrees ?? readTrees()) : null;
        if (signal.aborted) return;
        if (points?.length) {
          treeMesh((scratch ??= new Batch()), points);
          nextGrove = gpu.mesh(scratch, { x: view.x, y: view.y, unit: 1 / metres(view.y) });
        }
      } else trees.release();
      detailed = true;
      present();
    }
    function begin() {
      if (started || signal.aborted) return;
      started = true;
      void prepare().catch(() => {
        if (!signal.aborted) fail();
      });
    }
    return {
      begin,
      roads: () => ground,
      onCancel: (callback: () => void) => signal.addEventListener('abort', callback, { once: true }),
      commit() {
        if (signal.aborted) return;
        arrived = true;
        gate?.arrive();
        if (!started) begin();
        else present();
      },
    };
  }
  function draw(view: Lens, moving: boolean) {
    if (canvas.width !== view.width || canvas.height !== view.height) {
      canvas.width = view.width;
      canvas.height = view.height;
    }
    gpu.begin(view, !staged || !moving);
    if (view.zoom >= 11) {
      for (const tile of tiles.values()) if (!tile.cell.blocks && visibleCell(view, tile.cell)) gpu.draw(view, tile.mesh);
      if (view.zoom >= 14.65) {
        gpu.depth();
        for (const tile of tiles.values()) if (tile.cell.blocks && visibleCell(view, tile.cell)) gpu.draw(view, tile.mesh);
        if (grove && view.pitch) gpu.draw(view, grove);
      }
    }
    gpu.finish(view, line, approximate);
  }
  return {
    canvas,
    prime,
    symbols: gpu.symbols,
    draw,
    load,
    cancel,
    visibility(roads: boolean, names: boolean) {
      streets = roads;
      places = names;
      if (settled) labelView(settled);
    },
    trace(path: Point[], dashed: boolean) {
      gpu.release(line);
      line = path.length > 1 ? gpu.path(path.map(world)) : undefined;
      approximate = dashed;
    },
    destroy() {
      cancel();
      stopPrime?.();
      trees.clear();
      archives.clear();
      scratch = undefined;
      recentlyDrawn.clear();
      gpu.destroy();
      tiles.clear();
      canvas.remove();
      labels.remove();
    },
  };
}
