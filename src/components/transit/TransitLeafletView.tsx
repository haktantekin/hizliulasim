'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import type { LatLngTuple, Map as LeafletMap, Marker, PointTuple } from 'leaflet';
import Supercluster from 'supercluster';
import { canDrawTransitMap } from '@/lib/transit/map-lifecycle';
import { compactLeafletAttribution, OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from '@/lib/maps/leafletAttribution';
import { drawLeafletTransitRoute } from './TransitRouteMap';
import {
  createTransitLocationMarker,
  createTransitPointPin,
  createTransitPointPopup,
  getTransitMapPadding,
  hasTransitMapInsetsChanged,
  TRANSIT_EXPLORE_CENTER,
  TRANSIT_POINT_PIN_SIZE,
  TRANSIT_POINT_LAYERS,
  type TransitExploreMapViewProps,
  type TransitExplorePoint,
  type TransitMapInsets,
} from './transit-explore-map';

type Leaflet = typeof import('leaflet');
type PointLayer = keyof TransitExploreMapViewProps['points'];
type MapState = { leaflet: Leaflet; map: LeafletMap };
type CameraState = Pick<TransitExploreMapViewProps, 'model' | 'focusPosition'> & {
  padding: TransitMapInsets;
  width: number;
  height: number;
  overridden: boolean;
};

function centerAt(map: LeafletMap, position: LatLngTuple, zoom: number, padding: TransitMapInsets) {
  const offset: PointTuple = [(padding.right - padding.left) / 2, (padding.bottom - padding.top) / 2];
  const center = map.unproject(map.project(position, zoom).add(offset), zoom);
  map.setView(center, zoom, { animate: false });
}

function getPopupPadding(map: LeafletMap, insets: TransitMapInsets) {
  const { x, y } = map.getSize();
  const padding = getTransitMapPadding(insets, x, y, 12);
  return {
    autoPanPaddingTopLeft: [padding.left, padding.top] satisfies PointTuple,
    autoPanPaddingBottomRight: [padding.right, padding.bottom] satisfies PointTuple,
  };
}

function makePointMarker(leaflet: Leaflet, position: LatLngTuple, layer: PointLayer, count?: number) {
  const layerClass = `transit-${layer === 'pharmacies' ? 'pharmacy' : layer}-${count ? 'cluster' : 'pin'}`;
  const iconClassName = `${layerClass} rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue`;
  const pointIcon = !count ? createTransitPointPin(layer) : null;
  if (pointIcon) {
    const { width, height } = TRANSIT_POINT_PIN_SIZE;
    pointIcon.pin.className = 'pointer-events-none size-full';
    pointIcon.pin.setAttribute('aria-hidden', 'true');
    return leaflet.marker(position, {
      riseOnHover: true,
      zIndexOffset: -1000,
      icon: leaflet.divIcon({
        className: iconClassName,
        html: pointIcon.pin,
        iconSize: [width, height],
        iconAnchor: [width / 2, height],
        popupAnchor: [0, -height],
      }),
    });
  }

  const diameter = count ? (count >= 1000 ? 40 : 32) : 15;
  const dot = document.createElement('span');
  dot.className = 'pointer-events-none grid size-full place-items-center rounded-full border-2 border-white text-xs font-bold text-white shadow-md';
  dot.style.backgroundColor = TRANSIT_POINT_LAYERS[layer].color;
  if (count) dot.textContent = count.toLocaleString('tr-TR');

  return leaflet.marker(position, {
    riseOnHover: true,
    zIndexOffset: -1000,
    icon: leaflet.divIcon({
      className: iconClassName,
      html: dot,
      iconSize: [diameter, diameter],
      popupAnchor: [0, -diameter / 2],
    }),
  });
}

function setMarkerKeyboardAction(marker: Marker, label: string, activate: () => void) {
  marker.on('add', () => {
    const icon = marker.getElement();
    icon?.setAttribute('aria-label', label);
    icon?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      activate();
    });
  });
}

function usePointLayer(
  mapState: MapState | null,
  layer: PointLayer,
  points: TransitExplorePoint[],
  onSelectDestination: TransitExploreMapViewProps['onSelectDestination'],
  onOpenNearby: TransitExploreMapViewProps['onOpenNearby'],
  insetsRef: RefObject<TransitMapInsets>,
) {
  useEffect(() => {
    if (!mapState || !points.length) return;
    const { leaflet, map } = mapState;
    if (!map.getPane('markerPane')) return;

    const index = new Supercluster<TransitExplorePoint>({ radius: 44, extent: 256, maxZoom: 16 });
    index.load(points.map((point) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
      properties: point,
    })));

    const group = leaflet.layerGroup().addTo(map);
    const markers = new Map<string, Marker>();
    const { label } = TRANSIT_POINT_LAYERS[layer];

    function updateVisibleMarkers() {
      const bounds = map.getBounds().pad(0.1);
      const visible = index.getClusters(
        [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
        Math.floor(map.getZoom()),
      );
      const visibleKeys = new Set<string>();

      for (const { geometry, properties } of visible) {
        const [longitude, latitude] = geometry.coordinates;
        const position: LatLngTuple = [latitude, longitude];
        const key = 'cluster_id' in properties ? `cluster:${properties.cluster_id}` : `point:${properties.id}`;
        visibleKeys.add(key);
        if (markers.has(key)) continue;

        let marker: Marker;
        if ('cluster_id' in properties) {
          const { cluster_id, point_count } = properties;
          marker = makePointMarker(leaflet, position, layer, point_count);
          const expand = () => {
            const { x, y } = map.getSize();
            const zoom = index.getClusterExpansionZoom(cluster_id);
            centerAt(map, position, zoom, getTransitMapPadding(insetsRef.current, x, y));
          };
          marker.on('click', expand);
          setMarkerKeyboardAction(marker, `${point_count} nokta, ${label}. Yakınlaştır`, () => {
            map.getContainer().focus({ preventScroll: true });
            expand();
          });
        } else {
          marker = makePointMarker(leaflet, position, layer);
          const popup = createTransitPointPopup(layer, properties, (point) => {
            marker.closePopup();
            onSelectDestination(point);
          }, (anchor) => {
            marker.closePopup();
            onOpenNearby(anchor);
          });
          popup.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            marker.closePopup();
            marker.getElement()?.focus({ preventScroll: true });
          });
          function updatePopupPadding() {
            const options = marker.getPopup()?.options;
            if (options) Object.assign(options, getPopupPadding(map, insetsRef.current));
          }
          marker.on('click', updatePopupPadding).bindPopup(popup);
          setMarkerKeyboardAction(marker, properties.name, () => {
            updatePopupPadding();
            marker.openPopup();
            popup.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true });
          });
        }
        marker.addTo(group);
        markers.set(key, marker);
      }
      for (const [key, marker] of markers) {
        if (visibleKeys.has(key)) continue;
        group.removeLayer(marker);
        markers.delete(key);
      }
    }

    map.on('moveend', updateVisibleMarkers);
    updateVisibleMarkers();

    return () => {
      map.off('moveend', updateVisibleMarkers);
      group.remove();
    };
  }, [insetsRef, layer, mapState, onOpenNearby, onSelectDestination, points]);
}

export default function TransitLeafletView({
  model,
  points,
  onSelectDestination,
  onOpenNearby,
  onUnavailable,
  mapInsets,
  currentPosition,
  focusPosition,
  onControlsReady, onPickOrigin,
}: TransitExploreMapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const insetsRef = useRef(mapInsets);
  const cameraRef = useRef<CameraState | null>(null);
  const applyingCamera = useRef(false);
  const [mapState, setMapState] = useState<MapState | null>(null);

  useEffect(() => {
    insetsRef.current = mapInsets;
  }, [mapInsets]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let map: LeafletMap | undefined;

    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([leaflet]) => {
      if (cancelled) return;
      map = leaflet.map(container, { zoomControl: false });
      const [latitude, longitude] = TRANSIT_EXPLORE_CENTER;
      map.setView([latitude, longitude], 11);
      compactLeafletAttribution(map);
      leaflet.tileLayer(OPENSTREETMAP_TILE_URL, {
        maxZoom: 19,
        opacity: 0.76,
        attribution: OPENSTREETMAP_ATTRIBUTION,
      }).addTo(map);
      mapRef.current = map;
      cameraRef.current = null;
      setMapState({ leaflet, map });
    }).catch(() => {
      if (!cancelled) onUnavailable();
    });

    return () => {
      cancelled = true;
      if (mapRef.current === map) mapRef.current = null;
      map?.remove();
    };
  }, [onUnavailable]);

  useEffect(() => {
    if (!mapState || !onPickOrigin) return;
    const pick = ({latlng}: import('leaflet').LeafletMouseEvent) => onPickOrigin([latlng.lat, latlng.lng]);
    mapState.map.on('click', pick);
    return () => { mapState.map.off('click', pick); };
  }, [mapState, onPickOrigin]);

  usePointLayer(mapState, 'guides', points.guides, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'toilets', points.toilets, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'pharmacies', points.pharmacies, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'restaurants', points.restaurants, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'fuel', points.fuel, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'cargo', points.cargo, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'wifi', points.wifi, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'bread', points.bread, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'taxi', points.taxi, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'market', points.market, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'library', points.library, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'cafes', points.cafes, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'work', points.work, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'atms', points.atms, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'clinics', points.clinics, onSelectDestination, onOpenNearby, insetsRef);
  usePointLayer(mapState, 'parking', points.parking, onSelectDestination, onOpenNearby, insetsRef);

  useEffect(() => {
    if (!mapState || !model || !canDrawTransitMap(mapRef.current, mapState.map)) return;
    const { map, leaflet } = mapState;
    map.closePopup();
    return drawLeafletTransitRoute(leaflet, map, model, 'full', () => getPopupPadding(map, insetsRef.current));
  }, [mapState, model]);

  useEffect(() => {
    if (!mapState || !canDrawTransitMap(mapRef.current, mapState.map)) return;
    const { leaflet, map } = mapState;
    const container = map.getContainer();
    function markCameraChanged() {
      if (!applyingCamera.current && cameraRef.current) cameraRef.current.overridden = true;
    }
    function trackKeyboardPan(event: KeyboardEvent) {
      if (event.target === container && event.key.startsWith('Arrow')) markCameraChanged();
    }
    function zoomBy(delta: number) {
      const zoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getZoom() + delta));
      if (zoom === map.getZoom()) return;
      const { x, y } = map.getSize();
      const { left, top, right, bottom } = getTransitMapPadding(insetsRef.current, x, y);
      const anchor = leaflet.point((x + left - right) / 2, (y + top - bottom) / 2);
      map.setZoomAround(anchor, zoom, { animate: false });
    }
    map.on('dragstart zoomstart boxzoomstart', markCameraChanged);
    container.addEventListener('keydown', trackKeyboardPan);
    onControlsReady({ zoomIn: () => zoomBy(1), zoomOut: () => zoomBy(-1) });
    return () => {
      onControlsReady(null);
      map.off('dragstart zoomstart boxzoomstart', markCameraChanged);
      container.removeEventListener('keydown', trackKeyboardPan);
    };
  }, [mapState, onControlsReady]);

  useEffect(() => {
    if (!mapState || !currentPosition || !canDrawTransitMap(mapRef.current, mapState.map)) return;
    const { leaflet, map } = mapState;
    const { latitude, longitude, accuracy } = currentPosition;
    const position: LatLngTuple = [latitude, longitude];
    const location = leaflet.layerGroup().addTo(map);
    if (Number.isFinite(accuracy) && accuracy > 0) {
      leaflet.circle(position, {
        radius: accuracy, color: '#2563eb', weight: 1, opacity: 0.65, fillOpacity: 0.13, interactive: false,
      }).addTo(location);
    }
    leaflet.marker(position, {
      keyboard: false,
      interactive: false,
      zIndexOffset: 2000,
      icon: leaflet.divIcon({ className: '', html: createTransitLocationMarker(), iconSize: [18, 18] }),
    }).addTo(location);
    return () => { location.remove(); };
  }, [currentPosition, mapState]);

  useEffect(() => {
    if (!mapState || !canDrawTransitMap(mapRef.current, mapState.map)) return;
    const { map } = mapState;
    function updateCamera() {
      map.invalidateSize({ debounceMoveend: true });
      const { x: width, y: height } = map.getSize();
      if (!width || !height) return;
      const padding = getTransitMapPadding(mapInsets, width, height, 26);
      const previous = cameraRef.current;
      const layoutChanged = !previous || previous.width !== width || previous.height !== height
        || hasTransitMapInsetsChanged(previous.padding, padding);
      const shouldLocate = focusPosition && focusPosition !== previous?.focusPosition;
      const bounds = model?.bounds;
      const shouldFitRoute = bounds && (model !== previous?.model || (!previous.overridden && layoutChanged));
      const shouldCenterCity = !bounds && !previous?.model && !previous?.overridden && layoutChanged;
      const camera = { model, focusPosition, padding, width, height, overridden: previous?.overridden ?? false };
      cameraRef.current = camera;
      applyingCamera.current = true;
      try {
        if (shouldLocate) {
          const position: LatLngTuple = [focusPosition.latitude, focusPosition.longitude];
          centerAt(map, position, focusPosition.zoom ?? Math.max(map.getZoom(), 15), padding);
          camera.overridden = true;
        } else if (shouldFitRoute) {
          map.fitBounds(bounds, {
            paddingTopLeft: [padding.left, padding.top], paddingBottomRight: [padding.right, padding.bottom],
            maxZoom: 16, animate: false,
          });
          camera.overridden = false;
        } else if (shouldCenterCity) {
          centerAt(map, TRANSIT_EXPLORE_CENTER, map.getZoom(), padding);
        } else if (previous) {
          // Measure against the last applied layout so several small panel changes can accumulate.
          camera.padding = previous.padding;
          camera.width = previous.width;
          camera.height = previous.height;
          camera.overridden ||= Boolean(previous.model && !model);
        }
      } finally {
        applyingCamera.current = false;
      }
    }
    updateCamera();
    const observer = new ResizeObserver(updateCamera);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [focusPosition, mapInsets, mapState, model]);

  return (
    <>
      <div
        ref={containerRef}
        role="region"
        aria-label="Yol tarifi ve konum haritası"
        data-map-engine="leaflet"
        className="map-fullscreen-canvas h-full"
      />
      {!mapState && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-gray-600">Harita yükleniyor…</p>}
    </>
  );
}
