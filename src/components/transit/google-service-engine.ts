import type { InitialService } from '@/lib/maps/iett-link';
import type { Point } from '@/app/harita/ortakoy/engine-types';
import type { ServiceEngine } from '@/app/harita/ortakoy/ServiceMap';
import { pinLocation } from '@/app/harita/ortakoy/service-pins';
import { routeWorldWidth, sameRouteScale } from './google-route-scale';
import { clipRoute } from './clip-route';

export interface GoogleLine {
  selection: InitialService;
  close: () => void;
}

const locationOf = ([lng, lat]: Point) => ({ lat, lng });

// ServiceMap groups markers in 512-pixel world tiles. Google's raster
// tiles are 256 pixels, so a Google zoom level is one higher.
export function googleServiceEngine(map: google.maps.Map, line: SVGPathElement): ServiceEngine {
  let projection: google.maps.MapCanvasProjection | undefined;
  let overview = false;
  let tracking = false;
  let redraw = () => {};
  let bounds: google.maps.LatLngBounds | undefined;
  const root = map.getDiv();
  function frame(points: Point[]) {
    if (!points.length || !root.clientWidth || !root.clientHeight) return;
    if (!bounds) {
      bounds = new google.maps.LatLngBounds();
      for (const point of points) bounds.extend(locationOf(point));
    }
    map.fitBounds(bounds, {
      top: Math.min(145, root.clientHeight * 0.31), bottom: Math.min(60, root.clientHeight * 0.13),
      left: root.clientWidth < 300 ? 23 : 42, right: root.clientWidth < 300 ? 23 : 42,
    });
  }
  return {
    zoomLevel: () => (map.getZoom() ?? 12) - 1,
    project(point) {
      return projection?.fromLatLngToContainerPixel(locationOf(point)) ?? { x: -100, y: -100 };
    },
    trace(path, approximate, update) {
      // Use the same coordinate space as the stop pins, even while the
      // sheet resizes the Google div. Clip before handing long lines to SVG.
      const points = path.map(pinLocation);
      const anchor = points[0];
      let scale = 0;
      let lastX = NaN, lastY = NaN, width = 0, height = 0;
      line.style.strokeDasharray = approximate ? '6 7' : '';
      function render() {
        const offset = anchor && projection?.fromLatLngToContainerPixel(locationOf(anchor.point));
        if (!offset || !projection) return;
        const next = routeWorldWidth(projection);
        if (next === undefined) return;
        const rescale = !sameRouteScale(scale, next);
        const w = root.clientWidth, h = root.clientHeight;
        // Translate the previous drawing as Google pans. Only reclip the
        // full line when the viewport has used up the 64 px overscan.
        if (!rescale && width === w && height === h &&
          Math.abs(lastX - offset.x) < 60 && Math.abs(lastY - offset.y) < 60) {
          line.setAttribute('transform', 'translate(' + (offset.x - lastX) + ' ' + (offset.y - lastY) + ')');
          return;
        }
        if (rescale) {
          scale = next;
          for (const p of points) {
            p.x = (p.u - anchor.u) * scale;
            p.y = (p.v - anchor.v) * scale;
          }
        }
        lastX = offset.x;
        lastY = offset.y;
        width = w;
        height = h;
        const parts = clipRoute(points, w + 128, h + 128, lastX + 64, lastY + 64);
        line.removeAttribute('transform');
        line.setAttribute('d', parts.map(part =>
          'M' + part.path.map(p => (p.x - 64).toFixed(1) + ' ' + (p.y - 64).toFixed(1)).join('L')).join(' '));
      }
      redraw = () => { render(); update(); };
      const overlay = new google.maps.OverlayView();
      overlay.onAdd = () => {};
      overlay.onRemove = () => { projection = undefined; };
      overlay.draw = () => {
        projection = overlay.getProjection();
        redraw();
      };
      overlay.setMap(map);
      let pending = 0;
      const changed = map.addListener('bounds_changed', () => {
        if (!pending) pending = requestAnimationFrame(() => { pending = 0; redraw(); });
      });
      const drag = map.addListener('dragstart', () => { overview = false; tracking = false; });
      const idle = map.addListener('idle', redraw);
      const resize = new ResizeObserver(() => {
        if (overview) frame(path);
        redraw();
      });
      resize.observe(root);
      return () => {
        resize.disconnect();
        changed.remove();
        cancelAnimationFrame(pending);
        bounds = undefined;
        idle.remove();
        drag.remove();
        overlay.setMap(null);
        line.removeAttribute('d');
        line.removeAttribute('transform');
        redraw = () => {};
      };
    },
    overview(points) {
      tracking = false;
      overview = true;
      frame(points);
    },
    focus(point, zoom = 16.7) {
      overview = false;
      tracking = true;
      map.moveCamera({ center: locationOf(point), zoom: Math.min(19, Math.ceil(zoom + 1)) });
      redraw();
    },
    trackVehicle(point) {
      // Keep the selected bus in view on each GPS refresh until the user pans.
      if (tracking) map.setCenter(locationOf(point));
    },
  };
}
