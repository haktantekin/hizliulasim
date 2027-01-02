import { Marker, Popup, type Map as CityMap, type GeoJSONSource, type MapMouseEvent } from 'maplibre-gl';
import type { TransitPointLayer } from '@/lib/transit/points';
import type { TransitMapModel } from '@/lib/transit/map-model';
import { getModePresentation } from '@/lib/transit/presentation';
import { insideIstanbulMap } from '@/app/harita/ortakoy/istanbul';
import { longitudeLatitude, routeFeatures } from './transit-lines';
import { spreadWarnings, warningPin } from './walk-warning-pin';
import { nearbyAccessPoints, type Neighborhood } from '@/lib/transit/nearby-access';
import {
  TRANSIT_POINT_LAYERS,
  TRANSIT_POINT_PIN_SIZE,
  createTransitPointPin,
  createTransitPointPopup,
  createTransitRoutePopup,
  createTransitLocationMarker,
  type TransitExploreMapViewProps as View,
} from './transit-explore-map';

export function plotNearbyAccess({ map }: LiveView, layer: Neighborhood) {
  const pins = new Map<string, Marker>();
  const popup = new Popup({ offset: 30, maxWidth: '245px' });
  function update() {
    const b = map.getBounds();
    const { clientWidth, clientHeight } = map.getContainer();
    const points = nearbyAccessPoints(layer, [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()],
      map.getZoom(), clientWidth, clientHeight, ([lat, lng]) => map.project([lng, lat]));
    const stale = new Set(pins.keys());
    for (const point of points) {
      const [lat, lng] = point.coordinate;
      const key = point.kind + point.coordinate.join(',');
      stale.delete(key);
      if (pins.has(key)) continue;
      const element = warningPin(point, null, content => {
        popup.setLngLat([lng, lat]).setDOMContent(content).addTo(map);
      });
      pins.set(key, new Marker({ element, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(map));
    }
    for (const key of stale) {
      pins.get(key)?.remove();
      pins.delete(key);
    }
  }
  update();
  map.on('moveend', update);
  return () => {
    map.off('moveend', update);
    popup.remove();
    for (const pin of pins.values()) pin.remove();
  };
}

const empty = { type: 'FeatureCollection' as const, features: [] };
const get = (map: CityMap, id: string) => map.getSource<GeoJSONSource>(id);
const layers = Object.keys(TRANSIT_POINT_LAYERS) as TransitPointLayer[];

function addJourney(map: CityMap) {
  map.addSource('directions', { type: 'geojson', data: empty, tolerance: 0, maxzoom: 16 });
  for (const highlighted of [false, true])
    for (const casing of [true, false])
      for (const pattern of ['solid', 'dashed', 'dotted']) {
        map.addLayer({
          id: 'journey-' + [highlighted, casing, pattern].join('-'),
          type: 'line',
          source: 'directions',
          filter: ['all', ['==', ['get', 'highlighted'], highlighted], ['==', ['get', 'pattern'], pattern]],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': casing ? '#ffffff' : ['get', 'color'],
            'line-width': ['get', casing ? 'casingWidth' : 'routeWidth'],
            'line-opacity': ['get', casing ? 'casingOpacity' : 'routeOpacity'],
            ...(pattern === 'dashed'
              ? { 'line-dasharray': casing ? [1.25, 0.9] : [2, 1.4] }
              : pattern === 'dotted'
                ? { 'line-dasharray': [0.05, casing ? 1.33 : 2] }
                : {}),
          },
        });
      }
}

export function plannerLayers() {
  return new Popup({ offset: 14, maxWidth: '255px', closeOnClick: true });
}

function addDirectory(map: CityMap) {
  map.addSource('directory', {
    type: 'geojson',
    data: empty,
    cluster: true,
    clusterRadius: 36,
    clusterMaxZoom: 14,
  });
  map.addLayer({
    id: 'directory-cluster',
    source: 'directory',
    type: 'circle',
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': '#193d68',
      'circle-radius': 16,
      'circle-stroke-color': 'white',
      'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: 'directory-count',
    source: 'directory',
    type: 'symbol',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-font': ['sans-serif'],
      'text-size': 12,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': '#fff' },
  });
  for (const key of layers) {
    const icon = createTransitPointPin(key);
    if (icon)
      map.addImage('dir-' + key, icon.drawing.getImageData(0, 0, icon.pin.width, icon.pin.height), {
        pixelRatio: TRANSIT_POINT_PIN_SIZE.pixelRatio,
      });
  }
  map.addLayer({
    id: 'directory-pin',
    source: 'directory',
    type: 'symbol',
    filter: ['!', ['has', 'point_count']],
    layout: {
      'icon-image': ['concat', 'dir-', ['get', 'layer']],
      'icon-anchor': 'bottom',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });
}
export type LiveView = { map: CityMap; popup: Popup };
export function plotRoute({ map, popup }: LiveView, model: TransitMapModel | null) {
  // A line inspection owns a separate source. Do not create twelve empty
  // journey layers or their per-tile worker data until there is a journey.
  if (model && !get(map, 'directions')) addJourney(map);
  get(map, 'directions')?.setData(routeFeatures(model));
  const markers = model?.markers.map((marker) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'hu-direction-end';
    const mode = marker.points[0]?.mode;
    node.style.background = mode ? getModePresentation(mode).color : '#1d456e';
    node.dataset.active = String(marker.highlighted);
    node.title = marker.points.map((p) => p.action + ' ' + p.name).join(' · ');
    node.setAttribute('aria-label', node.title);
    const center = longitudeLatitude(marker.coordinate);
    node.onclick = (e) => {
      e.stopPropagation();
      popup.remove().setLngLat(center).setDOMContent(createTransitRoutePopup(marker)).addTo(map);
    };
    return new Marker({ element: node }).setLngLat(center).addTo(map);
  });
  const alerts = model?.warnings;
  const pins: { center: [number, number]; node: HTMLButtonElement }[] = [];
  if (alerts && markers) {
    for (const item of alerts.items) {
      const center = longitudeLatitude(item.coordinate);
      const node = warningPin(item, alerts, (content) => {
        popup.remove().setLngLat(center).setDOMContent(content).addTo(map);
      });
      pins.push({ center, node });
      markers.push(new Marker({ element: node, anchor: 'bottom' }).setLngLat(center).addTo(map));
    }
  }
  function arrange() {
    spreadWarnings(
      pins.map(({ center, node }) => ({ ...map.project(center), node })),
      model?.markers.map(m => map.project(longitudeLatitude(m.coordinate))) ?? [],
    );
  }
  if (pins.length) {
    arrange();
    map.on('moveend', arrange);
  }
  return () => {
    if (pins.length) map.off('moveend', arrange);
    markers?.forEach((m) => m.remove());
    popup.remove();
  };
}
export function highlightPlace({ map }: LiveView, point: [number, number]) {
  const element = document.createElement('span');
  element.setAttribute('aria-hidden', 'true');
  element.className = 'hu-chosen-point';
  const ring = new Marker({ element }).setLngLat(point).addTo(map);
  return () => {
    ring.remove();
  };
}
export function plotJourneyTarget(
  { map }: LiveView,
  name: string,
  label: string,
  coordinate: readonly [number, number],
) {
  const node = document.createElement('div');
  node.className = 'hu-stop-ahead';
  const text = document.createElement('span');
  const heading = document.createElement('small');
  heading.textContent = label;
  text.append(heading, name);
  node.append(text);
  return placeLabel(map, node, [coordinate[1], coordinate[0]]);
}
function placeLabel(map: CityMap, node: HTMLElement, point: [number, number]) {
  const marker = new Marker({ element: node }).setLngLat(point).addTo(map);
  return () => {
    marker.remove();
  };
}
export function plotPosition({ map }: LiveView, current: View['currentPosition'], following = false) {
  if (!current) return;
  const dot = createTransitLocationMarker();
  if (following) {
    dot.classList.add('hu-live-position');
    const text = document.createElement('span');
    text.textContent = 'Buradasın';
    dot.append(text);
  }
  const marker = new Marker({ element: dot }).setLngLat([current.longitude, current.latitude]).addTo(map);
  return () => {
    marker.remove();
  };
}
export function plotDirectory(
  { map, popup }: LiveView,
  points: View['points'] | null,
  pick: View['onSelectDestination'],
  nearby: View['onOpenNearby'],
  emptyPoint: (p: [number, number]) => void,
) {
  let active = true;
  let source = get(map, 'directory');
  if (!points) {
    source?.setData(empty);
    popup.remove();
    return;
  }
  const features = layers.flatMap((layer) =>
    layer === 'guides'
      ? []
      : points[layer].filter(insideIstanbulMap).map((p) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [p.longitude, p.latitude] },
          properties: { layer, id: p.id },
        })),
  );
  if (features.length && !source) {
    addDirectory(map);
    source = get(map, 'directory');
  }
  source?.setData({ type: 'FeatureCollection', features });
  function click(e: MapMouseEvent) {
    const feature = source && map.queryRenderedFeatures(e.point, {
      layers: ['directory-cluster', 'directory-pin'],
    })[0];
    if (!feature || feature.geometry.type !== 'Point') {
      if (!popup.isOpen()) emptyPoint([e.lngLat.lng, e.lngLat.lat]);
      return;
    }
    const [x, y] = feature.geometry.coordinates;
    const id = feature.properties.cluster_id;
    if (typeof id === 'number') {
      source
        ?.getClusterExpansionZoom(id)
        .then((zoom) => {
          if (active) map.easeTo({ center: [x, y], zoom: zoom + 0.15, duration: 300 });
        })
        .catch(() => {});
      return;
    }
    const layer = feature.properties.layer as TransitPointLayer;
    const p = points?.[layer]?.find((s) => s.id === feature.properties.id);
    if (!p) return;
    popup
      .remove()
      .setLngLat([x, y])
      .setDOMContent(
        createTransitPointPopup(
          layer,
          p,
          (value) => {
            popup.remove();
            pick(value);
          },
          (value) => {
            popup.remove();
            nearby(value);
          },
        ),
      )
      .addTo(map);
  }
  map.on('click', click);
  return () => {
    active = false;
    map.off('click', click);
    popup.remove();
  };
}

// When the next stop is below the rider the two default labels face each
// other. Move them to opposite sides without moving either coordinate.
export function arrangeJourneyLabels(
  { map }: LiveView,
  here: View['currentPosition'],
  target?: readonly [number, number],
) {
  const root = map.getContainer();
  function arrange() {
    const current = root.querySelector<HTMLElement>('.hu-live-position span');
    const ahead = root.querySelector<HTMLElement>('.hu-stop-ahead span');
    if (!current || !here) return;
    const a = map.project([here.longitude, here.latitude]);
    const b = target ? map.project([target[1], target[0]]) : null;
    const side = b && ahead && b.y > a.y + 12 && Math.abs(b.x - a.x) < 145;
    const clamp = (x: number, w: number) => Math.max(8, Math.min(x, root.clientWidth - w - 8));
    const shift = (el: HTMLElement, x: number, left: number, top: number) => {
      el.style.transform = 'none';
      el.style.left = clamp(left, el.offsetWidth) - x + 6 + 'px';
      el.style.top = 6 + top + 'px';
      el.style.bottom = 'auto';
    };
    if (b && ahead) {
      const left = side
        ? b.x + ahead.offsetWidth + 22 < root.clientWidth
          ? b.x + 17
          : b.x - 17 - ahead.offsetWidth
        : b.x - ahead.offsetWidth / 2;
      shift(ahead, b.x, left, side ? -ahead.offsetHeight / 2 : -ahead.offsetHeight - 15);
    }
    shift(current, a.x, a.x - current.offsetWidth / 2, side ? -current.offsetHeight - 16 : 15);
  }
  const frame = requestAnimationFrame(arrange);
  map.on('moveend', arrange);
  map.on('resize', arrange);
  return () => {
    cancelAnimationFrame(frame);
    map.off('moveend', arrange);
    map.off('resize', arrange);
  };
}
