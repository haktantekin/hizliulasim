import { paintedSegments, type TransitMapModel } from '@/lib/transit/map-model';
import { getTransitPathStyle } from '@/lib/transit/map-style';
import { createTransitRoutePopup, type TransitMapPosition } from './transit-explore-map';
import { routeWorldWidth, sameRouteScale } from './google-route-scale';
import { clipRoute } from './clip-route';
import { spreadWarnings, warningPin } from './walk-warning-pin';

// A single route surface, translated by Maps along with the street tiles.
// Reproject vertices on zoom, not on each GPS update or pan.
export function drawGoogleJourney(map: google.maps.Map, popup: google.maps.InfoWindow, model: TransitMapModel) {
  const overlay = new google.maps.OverlayView();
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden';
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const active = model.segments.some(s => s.highlighted);
  const paths = paintedSegments(model).filter(s => s.coordinates.length > 1)
    .sort((a, b) => Number(a.highlighted) - Number(b.highlighted))
    .map(({ coordinates, highlighted, dashed, dotted, color }) => {
      const style = getTransitPathStyle({ size: 'full', highlighted, dashed, dotted, dimmed: active && !highlighted });
      return {
        strokes: [style.casing, { ...style.route, color }],
        points: coordinates,
      };
    });
  const pad = 64;
  let anchor: google.maps.LatLng | undefined;
  let scale: number | undefined;
  let width = 0, height = 0;
  let reference: google.maps.LatLng | undefined;
  let projectedPaths: {x:number; y:number}[][] = [];
  function renderRoute(projection: google.maps.MapCanvasProjection) {
    const center = map.getCenter();
    if (!center) return;
    const div = map.getDiv();
    const w = div.clientWidth + pad * 2, h = div.clientHeight + pad * 2;
    const current = projection.fromLatLngToDivPixel(center);
    const pixels = routeWorldWidth(projection);
    if (!current || pixels === undefined) return;
    const rescale = !sameRouteScale(scale, pixels);
    let origin = anchor && projection.fromLatLngToDivPixel(anchor);
    if (!origin || rescale || w !== width || h !== height ||
        Math.max(Math.abs(current.x-origin.x), Math.abs(current.y-origin.y)) > pad - 12) {
      anchor = center;
      origin = current;
      width = w;
      height = h;
      svg.setAttribute('width', String(w));
      svg.setAttribute('height', String(h));
      const group = document.createDocumentFragment();
      // A pan translates the whole north-up raster map by the same
      // amount. Reuse the offsets even if Maps rebases its overlay pane.
      let base = reference && projection.fromLatLngToDivPixel(reference);
      if (!base || rescale) {
        scale = pixels;
        reference = center;
        base = current;
        projectedPaths = paths.map(({points}) => {
          const offsets = [];
          for (const [lat,lng] of points) {
            const p = projection.fromLatLngToDivPixel(new google.maps.LatLng(lat,lng));
            if (p) offsets.push({x: p.x-current.x, y: p.y-current.y});
          }
          return offsets;
        });
      }
      const dx = base.x-current.x+w/2, dy = base.y-current.y+h/2;
      for (const [index, {strokes}] of paths.entries()) {
        const parts = clipRoute(projectedPaths[index], w, h, dx, dy).map(({ offset, path }) => ({
          offset, d: 'M' + path.map(p => p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join('L'),
        }));
        for (const line of strokes) {
          for (const {d,offset} of parts) {
            const path = document.createElementNS(ns, 'path');
            path.setAttribute('d', d);
            path.setAttribute('stroke', line.color);
            path.setAttribute('stroke-width', String(line.weight));
            path.setAttribute('stroke-opacity', String(line.opacity));
            if (line.dashArray) {
              path.setAttribute('stroke-dasharray', line.dashArray);
              path.setAttribute('stroke-dashoffset', String(offset));
            }
            group.append(path);
          }
        }
      }
      svg.replaceChildren(group);
    }
    svg.style.left = (origin.x - width/2) + 'px';
    svg.style.top = (origin.y - height/2) + 'px';
  }
  const buttons = model.markers.map(marker => {
    const [lat,lng] = marker.coordinate;
    const center = new google.maps.LatLng(lat,lng);
    const { role, name } = marker.points[0];
    const node = document.createElement('button');
    node.type = 'button';
    node.title = name;
    node.setAttribute('aria-label', name);
    node.style.cssText = 'position:absolute;border-radius:50%;border:3px solid white;transform:translate(-50%,-50%)';
    node.style.width = node.style.height = marker.highlighted ? '23px' : '17px';
    node.style.background = role === 'origin' ? '#16805b' : role === 'destination' ? '#d94924' : '#25467d';
    google.maps.OverlayView.preventMapHitsFrom(node);
    node.onclick = () => {
      popup.setContent(createTransitRoutePopup(marker));
      popup.setPosition(center);
      popup.open({map, shouldFocus:false});
    };
    return { center, node };
  });
  const alerts = model.warnings;
  if (alerts) for (const item of alerts.items) {
    const center = new google.maps.LatLng(...item.coordinate);
    const node = warningPin(item, alerts, content => {
      popup.setContent(content);
      popup.setPosition(center);
      popup.open({map, shouldFocus:false});
    });
    node.style.position = 'absolute';
    node.style.transform = 'translate(-50%, -100%)';
    google.maps.OverlayView.preventMapHitsAndGesturesFrom(node);
    buttons.push({ center, node });
  }
  let bounds: google.maps.MapsEventListener | undefined;
  let idle: google.maps.MapsEventListener | undefined;
  let frame = 0;
  function refresh() {
    cancelAnimationFrame(frame);
    frame = 0;
    const projection = overlay.getProjection();
    if (!projection || !svg.parentNode) return;
    renderRoute(projection);
    const pins = [], endpoints = [];
    for (const { node, center } of buttons) {
      const p = projection.fromLatLngToDivPixel(center);
      if (!p) continue;
      node.style.left = p.x + 'px';
      node.style.top = p.y + 'px';
      if (node.dataset.warning) pins.push({node,x:p.x,y:p.y});
      else endpoints.push(p);
    }
    if (pins.length) spreadWarnings(pins,endpoints);
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(refresh);
  }
  overlay.onAdd = () => {
    const panes = overlay.getPanes();
    panes?.overlayLayer.append(svg);
    bounds = map.addListener('bounds_changed', schedule);
    idle = map.addListener('idle', schedule);
    for (const {node} of buttons) panes?.overlayMouseTarget.append(node);
  };
  overlay.draw = refresh;
  overlay.onRemove = () => {
    bounds?.remove();
    idle?.remove();
    cancelAnimationFrame(frame);
    frame = 0;
    svg.remove();
    anchor = undefined;
    scale = undefined;
    for (const { node } of buttons) node.remove();
  };
  overlay.setMap(map);
  return overlay;
}

// Keep a single dot and accuracy ring for the whole watchPosition session.
export function googleLocation(map: google.maps.Map) {
  const overlay = new google.maps.OverlayView();
  const node = document.createElement('div');
  node.style.cssText = 'position:absolute;pointer-events:none;transform:translate(-50%,-50%);border-radius:50%;border:1px solid #2563eb44;background:#2563eb1a';
  const dot = document.createElement('span');
  dot.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:19px;height:19px;border-radius:50%;border:3px solid white;background:#2563eb';
  node.append(dot);
  let point: google.maps.LatLng | undefined;
  let radius = 0;
  overlay.onAdd = () => { overlay.getPanes()?.markerLayer.append(node); };
  overlay.onRemove = () => node.remove();
  overlay.draw = () => {
    const projection = overlay.getProjection();
    const p = point && projection?.fromLatLngToDivPixel(point);
    node.hidden = !p;
    if (!p || !point) return;
    node.style.left = p.x + 'px';
    node.style.top = p.y + 'px';
    const metersPerPixel = Math.cos(point.lat()*Math.PI/180)*40075017/projection.getWorldWidth();
    node.style.width = node.style.height = (2 * radius / metersPerPixel) + 'px';
  };
  node.hidden = true;
  overlay.setMap(map);
  return {
    update(fix: TransitMapPosition | null | undefined) {
      point = fix ? new google.maps.LatLng(fix.latitude, fix.longitude) : undefined;
      radius = fix ? Math.min(fix.accuracy, 20000) : 0;
      overlay.draw();
    },
    remove: () => overlay.setMap(null),
  };
}
