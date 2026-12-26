'use client';

import { useEffect, useRef, useState } from 'react';
import * as mapboxgl from 'mapbox-gl/esm';
import type { GeoJSONSource, LngLatLike, Map as MapboxMap, MapMouseEvent } from 'mapbox-gl/esm';
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson';
import 'mapbox-gl/dist/mapbox-gl.css';
import { selectTransitRouteLandmarks } from '@/lib/transit/map-landmarks';
import type { TransitMapModel } from '@/lib/transit/map-model';
import { getTransitPathStyle } from '@/lib/transit/map-style';
import { getModePresentation } from '@/lib/transit/presentation';
import {
  TRANSIT_EXPLORE_CENTER,
  TRANSIT_POINT_PIN_SIZE,
  TRANSIT_POINT_LAYERS,
  EMPTY_TRANSIT_MAP_INSETS,
  createTransitLocationMarker,
  createTransitPointPin,
  createTransitPointPopup,
  createTransitRoutePopup,
  getTransitMapPadding,
  hasTransitMapInsetsChanged,
  type TransitExploreMapViewProps,
  type TransitMapInsets,
} from './transit-explore-map';

const pointLayers = ['toilets', 'guides', 'pharmacies', 'restaurants', 'parking', 'fuel', 'atms', 'clinics', 'cargo', 'wifi', 'bread', 'taxi', 'market', 'library', 'cafes', 'work'] as const;
const routeSource = 'transit-journey';
const landmarkSource = 'transit-route-landmarks';
const landmarkPin = `${landmarkSource}-pin`;
const landmarkLabel = `${landmarkSource}-label`;
const locationSource = 'transit-current-location-accuracy';
const startupTimeout = 12_000;

type PointLayer = (typeof pointLayers)[number];
type RouteProperties = {
  color: string;
  pattern: 'solid' | 'dashed' | 'dotted';
  highlighted: boolean;
  casingWidth: number;
  casingOpacity: number;
  routeWidth: number;
  routeOpacity: number;
};

function longitudeLatitude([latitude, longitude]: readonly [number, number]): [number, number] {
  return [longitude, latitude];
}

function pointSourceId(layer: PointLayer) {
  return `transit-${layer}`;
}

const clickableLayers = [landmarkPin, landmarkLabel, ...pointLayers.flatMap((layer) => {
  const id = pointSourceId(layer);
  return [`${id}-pin`, `${id}-cluster`, `${id}-count`];
})];

function pointPinLayout(image: string) {
  return {
    'icon-image': image,
    'icon-anchor': 'bottom',
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  } as const;
}

function emphasizeBasemapLabels(map: MapboxMap) {
  const labelColors = {
    'poi-label': '#42566e',
    'settlement-major-label': '#364b65',
    'settlement-minor-label': '#415571',
    'settlement-subdivision-label': '#526179',
    'road-label-simple': '#596579',
  };
  for (const [layer, color] of Object.entries(labelColors)) {
    if (!map.getLayer(layer)) continue;
    map.setPaintProperty(layer, 'text-color', color);
    map.setPaintProperty(layer, 'text-halo-color', '#ffffff');
    map.setPaintProperty(layer, 'text-halo-width', 1.15);
  }
  if (map.getLayer('poi-label')) {
    // Keep the city view selective and reveal additional landmarks around street-level routes.
    map.setFilter('poi-label', ['<=', ['get', 'filterrank'], ['step', ['zoom'], 1, 12, 2, 15, 3]]);
  }
}

function addRouteLandmarkLayers(map: MapboxMap) {
  map.addSource(landmarkSource, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const guidePin = `${pointSourceId('guides')}-pin`;
  if (map.hasImage(guidePin)) {
    map.addLayer({
      id: landmarkPin,
      type: 'symbol',
      source: landmarkSource,
      minzoom: 10,
      layout: pointPinLayout(guidePin),
    });
  } else {
    map.addLayer({
      id: landmarkPin,
      type: 'circle',
      source: landmarkSource,
      minzoom: 10,
      paint: {
        'circle-color': TRANSIT_POINT_LAYERS.guides.color,
        'circle-radius': 5,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
  }
  map.addLayer({
    id: landmarkLabel,
    type: 'symbol',
    source: landmarkSource,
    minzoom: 10,
    layout: {
      'text-field': ['get', 'label'],
      'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 10, 12, 16, 14],
      'text-max-width': 12,
      'text-variable-anchor': ['top', 'right', 'left', 'bottom'],
      'text-radial-offset': 0.7,
      'text-padding': 6,
      'text-justify': 'auto',
    },
    paint: { 'text-color': '#263b58', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
  });
}

function addPointLayers(map: MapboxMap, layer: PointLayer) {
  const id = pointSourceId(layer);
  const { color } = TRANSIT_POINT_LAYERS[layer];
  map.addSource(id, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    cluster: true,
    clusterMaxZoom: 14,
    clusterRadius: 38,
  });
  map.addLayer({
    id: `${id}-cluster`,
    type: 'circle',
    source: id,
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': color,
      'circle-radius': ['step', ['get', 'point_count'], 15, 25, 18, 100, 21],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: `${id}-count`,
    type: 'symbol',
    source: id,
    filter: ['has', 'point_count'],
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
      'text-size': 12,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': '#ffffff' },
  });
  const pointIcon = createTransitPointPin(layer);
  if (pointIcon) {
    const pinId = `${id}-pin`;
    const { pin, drawing } = pointIcon;
    map.addImage(pinId, drawing.getImageData(0, 0, pin.width, pin.height), {
      pixelRatio: TRANSIT_POINT_PIN_SIZE.pixelRatio,
    });
    map.addLayer({
      id: pinId,
      type: 'symbol',
      source: id,
      filter: ['!', ['has', 'point_count']],
      layout: pointPinLayout(pinId),
    });
    return;
  }

  map.addLayer({
    id: `${id}-pin`,
    type: 'circle',
    source: id,
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-color': color,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 5, 16, 8],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2,
    },
  });
}

function addRouteLayers(map: MapboxMap) {
  map.addSource(routeSource, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  // Draw the active section above the rest of the itinerary, including its outline.
  for (const highlighted of [false, true]) {
    for (const casing of [true, false]) {
      for (const pattern of ['solid', 'dashed', 'dotted'] as const) {
        map.addLayer({
          id: `${routeSource}-${highlighted}-${casing}-${pattern}`,
          type: 'line',
          source: routeSource,
          filter: ['all', ['==', ['get', 'highlighted'], highlighted], ['==', ['get', 'pattern'], pattern]],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': casing ? '#ffffff' : ['get', 'color'],
            'line-width': ['get', casing ? 'casingWidth' : 'routeWidth'],
            'line-opacity': ['get', casing ? 'casingOpacity' : 'routeOpacity'],
            ...(pattern === 'dashed' && { 'line-dasharray': casing ? [1.25, 0.9] : [2, 1.4] }),
            // Mapbox measures intervals in line widths. The halo is 1.5 times wider.
            ...(pattern === 'dotted' && { 'line-dasharray': [0, casing ? 2 / 1.5 : 2] }),
          },
        });
      }
    }
  }
}

function addLocationLayer(map: MapboxMap) {
  map.addSource(locationSource, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: locationSource,
    type: 'fill',
    source: locationSource,
    paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.18, 'fill-outline-color': '#2563eb' },
  });
}

function getCameraPadding(map: MapboxMap, insets: TransitMapInsets, margin = 0) {
  const { clientWidth, clientHeight } = map.getContainer();
  return getTransitMapPadding(insets, clientWidth, clientHeight, margin);
}

function overviewZoom(width: number, insets: TransitMapInsets) {
  // Keep the city's original geographic coverage as the usable map grows around the sidebar.
  const usableWidth = Math.max(820, width - insets.left - insets.right);
  return 10 + Math.min(1.1, Math.log2(usableWidth / 820));
}

function frameTransitOverview(map: MapboxMap, insets: TransitMapInsets) {
  map.jumpTo({
    center: longitudeLatitude(TRANSIT_EXPLORE_CENTER),
    zoom: overviewZoom(map.getContainer().clientWidth, insets),
    padding: getCameraPadding(map, insets),
    retainPadding: false,
  });
}

function fitTransitRoute(map: MapboxMap, [southWest, northEast]: NonNullable<TransitMapModel['bounds']>, insets: TransitMapInsets) {
  map.fitBounds([longitudeLatitude(southWest), longitudeLatitude(northEast)], {
    padding: getCameraPadding(map, insets, 36), maxZoom: 18, linear: true, duration: 0, retainPadding: false,
  });
}

function locationAccuracyGeometry(center: mapboxgl.LngLat, accuracy: number): FeatureCollection<Polygon> {
  if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 20_000) {
    return { type: 'FeatureCollection', features: [] };
  }
  const bounds = center.toBounds(accuracy);
  const longitudeRadius = (bounds.getEast() - bounds.getWest()) / 2;
  const latitudeRadius = (bounds.getNorth() - bounds.getSouth()) / 2;
  const ring = Array.from({ length: 48 }, (_, index) => {
    const angle = index / 48 * Math.PI * 2;
    return [center.lng + longitudeRadius * Math.cos(angle), center.lat + latitudeRadius * Math.sin(angle)];
  });
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } }],
  };
}

function routeFeatures(model: TransitMapModel | null): FeatureCollection<LineString, RouteProperties> {
  const segments = model?.segments ?? [];
  const hasActiveSegment = segments.some(({ highlighted }) => highlighted);
  return {
    type: 'FeatureCollection',
    features: segments.filter(({ coordinates }) => coordinates.length >= 2).map((segment) => {
      const { color, coordinates, dashed, dotted, highlighted } = segment;
      const { casing, route } = getTransitPathStyle({ size: 'full', dashed, dotted, highlighted, dimmed: hasActiveSegment && !highlighted });
      return {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coordinates.map(longitudeLatitude) },
        properties: {
          color, pattern: dotted ? 'dotted' : dashed ? 'dashed' : 'solid', highlighted,
          casingWidth: casing.weight, casingOpacity: casing.opacity,
          routeWidth: route.weight, routeOpacity: route.opacity,
        },
      };
    }),
  };
}

function showPopup(
  map: MapboxMap, popup: mapboxgl.Popup, coordinates: LngLatLike, content: HTMLElement, anchor?: HTMLElement,
) {
  function close() {
    popup.remove();
    (anchor ?? map.getCanvas()).focus();
  }
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'absolute right-1 top-0 cursor-pointer px-1 text-lg leading-none';
  closeButton.textContent = '×';
  closeButton.setAttribute('aria-label', 'Bilgiyi kapat');
  closeButton.addEventListener('click', close);
  const wrapper = document.createElement('div');
  wrapper.className = 'relative pr-4';
  wrapper.append(content, closeButton);
  wrapper.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
  });
  popup.remove();
  popup.setLngLat(coordinates).setDOMContent(wrapper).addTo(map);
}

type MapView = { map: MapboxMap; popup: mapboxgl.Popup };
type Props = TransitExploreMapViewProps & { accessToken: string };

export default function TransitMapboxView({
  accessToken, model, onPickOrigin, onUnavailable, points, onSelectDestination, onOpenNearby, mapInsets, currentPosition, focusPosition, onControlsReady,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const currentMap = useRef<MapboxMap | null>(null);
  const unavailable = useRef(onUnavailable);
  const latestInsets = useRef(mapInsets);
  const fittedInsets = useRef(EMPTY_TRANSIT_MAP_INSETS);
  const cameraMode = useRef<'initial' | 'route' | 'location' | 'manual'>('initial');
  const [view, setView] = useState<MapView | null>(null);

  useEffect(() => {
    if (!view || !onPickOrigin) return;
    const pick = ({lngLat, point}: MapMouseEvent) => {
      if (view.map.queryRenderedFeatures(point, { layers: clickableLayers }).length) return;
      onPickOrigin([lngLat.lat, lngLat.lng]);
    };
    view.map.on('click', pick);
    return () => { view.map.off('click', pick); };
  }, [view, onPickOrigin]);

  useEffect(() => { unavailable.current = onUnavailable; }, [onUnavailable]);
  useEffect(() => { latestInsets.current = mapInsets; }, [mapInsets]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let failed = false;
    let ready = false;
    let map: MapboxMap | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    function fail() {
      if (cancelled || failed) return;
      failed = true;
      clearTimeout(timeout);
      unavailable.current();
    }

    // The deferred start avoids a second billable initialization during development effect replay.
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        if (!mapboxgl.supported(true)) {
          fail();
          return;
        }
        const instance = new mapboxgl.Map({
          container,
          accessToken,
          style: 'mapbox://styles/mapbox/light-v11',
          projection: 'mercator',
          language: 'tr',
          center: longitudeLatitude(TRANSIT_EXPLORE_CENTER),
          zoom: overviewZoom(container.clientWidth, latestInsets.current),
          maxPitch: 0,
          dragRotate: false,
          renderWorldCopies: false,
          performanceMetricsCollection: false,
          failIfMajorPerformanceCaveat: true,
          locale: {
            'Map.Title': 'İstanbul ulaşım haritası',
            'AttributionControl.ToggleAttribution': 'Harita kaynakları',
            'LogoControl.Title': 'Mapbox ana sayfası',
          },
        });
        map = instance;
        currentMap.current = instance;
        instance.touchZoomRotate.disableRotation();
        timeout = setTimeout(fail, startupTimeout);
        instance.on('webglcontextlost', fail);
        instance.on('error', ({ error }) => {
          if (!ready && error && 'status' in error && (error.status === 401 || error.status === 403)) fail();
        });
        instance.once('load', () => {
          if (cancelled || failed) return;
          clearTimeout(timeout);
          try {
            emphasizeBasemapLabels(instance);
            addLocationLayer(instance);
            pointLayers.forEach((layer) => addPointLayers(instance, layer));
            addRouteLayers(instance);
            addRouteLandmarkLayers(instance);
            cameraMode.current = 'initial';
            fittedInsets.current = latestInsets.current;
            frameTransitOverview(instance, fittedInsets.current);
            ready = true;
            setView({ map: instance, popup: new mapboxgl.Popup({ offset: 10, closeButton: false }) });
          } catch {
            fail();
          }
        });
      } catch {
        fail();
      }
    });

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      if (currentMap.current === map) currentMap.current = null;
      map?.remove();
    };
  }, [accessToken]);

  useEffect(() => {
    if (!view || currentMap.current !== view.map) return;
    const { map } = view;
    function markManual() { cameraMode.current = 'manual'; }
    function onUserZoom(event: { originalEvent?: unknown }) {
      if (event.originalEvent) markManual();
    }
    map.on('dragstart', markManual);
    map.on('zoomstart', onUserZoom);
    onControlsReady({
      zoomIn: () => { markManual(); map.zoomIn(); },
      zoomOut: () => { markManual(); map.zoomOut(); },
    });
    const container = map.getContainer();
    let width = container.clientWidth;
    let height = container.clientHeight;
    const observer = new ResizeObserver(() => {
      const nextWidth = container.clientWidth;
      const nextHeight = container.clientHeight;
      if (width === nextWidth && height === nextHeight) return;
      width = nextWidth;
      height = nextHeight;
      map.resize();
      if (cameraMode.current === 'initial') {
        fittedInsets.current = latestInsets.current;
        frameTransitOverview(map, fittedInsets.current);
      }
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      onControlsReady(null);
      if (currentMap.current === map) {
        map.off('dragstart', markManual);
        map.off('zoomstart', onUserZoom);
      }
    };
  }, [view, onControlsReady]);

  useEffect(() => {
    if (!view || currentMap.current !== view.map) return;
    const { map, popup } = view;
    for (const layer of pointLayers) {
      const data: FeatureCollection<Point, { id: string }> = {
        type: 'FeatureCollection',
        features: points[layer].map(({ id, latitude, longitude }) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [longitude, latitude] },
          properties: { id },
        })),
      };
      map.getSource<GeoJSONSource>(pointSourceId(layer))?.setData(data);
    }

    let active = true;
    function handlePoint(event: MapMouseEvent) {
      const [feature] = map.queryRenderedFeatures(event.point, { layers: clickableLayers });
      if (!feature || feature.geometry.type !== 'Point') return;
      const layer = feature.source === landmarkSource ? 'guides' : pointLayers.find((key) => pointSourceId(key) === feature.source);
      if (!layer) return;
      const [longitude, latitude] = feature.geometry.coordinates;
      const center: [number, number] = [longitude, latitude];
      const clusterId = feature.properties?.cluster_id;
      if (typeof clusterId === 'number') {
        map.getSource<GeoJSONSource>(pointSourceId(layer))?.getClusterExpansionZoom(clusterId, (error, zoom) => {
          if (active && !error && typeof zoom === 'number') {
            cameraMode.current = 'manual';
            map.easeTo({ center, zoom, padding: getCameraPadding(map, latestInsets.current), retainPadding: false });
          }
        });
        return;
      }
      const point = points[layer].find(({ id }) => id === feature.properties?.id);
      if (point) {
        const content = createTransitPointPopup(layer, point, (target) => {
          if (layer === 'pharmacies' || layer === 'restaurants' || layer === 'parking') popup.remove();
          onSelectDestination(target);
        }, (anchor) => {
          popup.remove();
          onOpenNearby(anchor);
        });
        showPopup(map, popup, center, content);
      }
    }

    function setPointer() { map.getCanvas().style.cursor = 'pointer'; }
    function clearPointer() { map.getCanvas().style.cursor = ''; }

    map.on('click', handlePoint);
    for (const layer of clickableLayers) {
      map.on('mouseenter', layer, setPointer);
      map.on('mouseleave', layer, clearPointer);
    }
    return () => {
      active = false;
      popup.remove();
      if (currentMap.current !== map) return;
      map.off('click', handlePoint);
      for (const layer of clickableLayers) {
        map.off('mouseenter', layer, setPointer);
        map.off('mouseleave', layer, clearPointer);
      }
      clearPointer();
    };
  }, [view, points, onSelectDestination, onOpenNearby]);

  useEffect(() => {
    if (!view || currentMap.current !== view.map) return;
    const landmarks = selectTransitRouteLandmarks(points.guides, model);
    const data: FeatureCollection<Point, { id: string; label: string }> = {
      type: 'FeatureCollection',
      features: landmarks.map(({ point: { id, latitude, longitude }, label }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
        properties: { id, label },
      })),
    };
    view.map.getSource<GeoJSONSource>(landmarkSource)?.setData(data);
  }, [view, model, points.guides]);

  useEffect(() => {
    if (!view || currentMap.current !== view.map) return;
    const { map, popup } = view;
    map.getSource<GeoJSONSource>(routeSource)?.setData(routeFeatures(model));
    if (!model) return;
    popup.remove();
    const markers = model.markers.map((point) => {
      const button = document.createElement('button');
      const mode = point.points[0]?.mode;
      const label = point.points.map(({ action, name }) => `${action} ${name}`).join(' · ');
      const coordinate = longitudeLatitude(point.coordinate);
      button.type = 'button';
      button.className = `cursor-pointer rounded-full border-2 border-white shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue ${point.highlighted ? 'size-5 ring-2 ring-brand-soft-blue' : 'size-4'}`;
      button.style.backgroundColor = mode ? getModePresentation(mode).color : '#304269';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        showPopup(map, popup, coordinate, createTransitRoutePopup(point), button);
      });
      return new mapboxgl.Marker({ element: button }).setLngLat(coordinate).addTo(map);
    });
    return () => {
      popup.remove();
      markers.forEach((marker) => marker.remove());
    };
  }, [view, model]);

  useEffect(() => {
    if (!view || currentMap.current !== view.map || !model?.bounds) return;
    const { map } = view;
    const bounds = model.bounds;
    cameraMode.current = 'route';
    const frame = requestAnimationFrame(() => {
      if (cameraMode.current !== 'route') return;
      fittedInsets.current = latestInsets.current;
      fitTransitRoute(map, bounds, fittedInsets.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [view, model]);

  useEffect(() => {
    if (!view || currentMap.current !== view.map || !hasTransitMapInsetsChanged(fittedInsets.current, mapInsets)) return;
    const { map } = view;
    const timer = setTimeout(() => {
      if (!hasTransitMapInsetsChanged(fittedInsets.current, mapInsets)) return;
      if (cameraMode.current === 'route' && model?.bounds) {
        fitTransitRoute(map, model.bounds, mapInsets);
      } else if (cameraMode.current === 'initial') {
        frameTransitOverview(map, mapInsets);
      } else {
        return;
      }
      fittedInsets.current = mapInsets;
    }, 150);
    return () => clearTimeout(timer);
  }, [view, mapInsets, model]);

  useEffect(() => {
    if (!view || currentMap.current !== view.map || !currentPosition) return;
    const { map } = view;
    const center = new mapboxgl.LngLat(currentPosition.longitude, currentPosition.latitude);
    const marker = new mapboxgl.Marker({ element: createTransitLocationMarker() }).setLngLat(center).addTo(map);
    const source = map.getSource<GeoJSONSource>(locationSource);
    source?.setData(locationAccuracyGeometry(center, currentPosition.accuracy));
    return () => {
      marker.remove();
      if (currentMap.current === map) source?.setData({ type: 'FeatureCollection', features: [] });
    };
  }, [view, currentPosition]);

  useEffect(() => {
    if (!view || currentMap.current !== view.map || !focusPosition) return;
    const { map, popup } = view;
    const center = new mapboxgl.LngLat(focusPosition.longitude, focusPosition.latitude);
    popup.remove();
    cameraMode.current = 'location';
    const radius = Math.min(20_000, Math.max(20, focusPosition.accuracy || 0));
    map.fitBounds(center.toBounds(radius), {
      padding: getCameraPadding(map, latestInsets.current, 36), retainPadding: false,
      maxZoom: 16, duration: 0,
    });
  }, [view, focusPosition]);

  return (
    <>
      <div ref={containerRef} className="map-fullscreen-canvas h-full w-full" data-map-engine="mapbox" />
      {!view && (
        <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-gray-600">
          Harita yükleniyor…
        </p>
      )}
    </>
  );
}
