'use client';

import { useEffect, useRef, useState } from 'react';
import Supercluster from 'supercluster';
import { loadGoogleMaps, subscribeToGoogleMapsAuthFailure } from '../bus/google-maps-loader';
import { getTransitPathStyle } from '@/lib/transit/map-style';
import type { Coordinate } from '@/lib/transit/contracts';
import { createTransitPointPin, createTransitPointPopup, createTransitRoutePopup, TRANSIT_EXPLORE_CENTER,
  TRANSIT_POINT_LAYERS, type TransitExploreMapViewProps, type TransitExplorePoint } from './transit-explore-map';

const soft: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{color: '#f4f5f6'}] },
  { elementType: 'labels.text.fill', stylers: [{color: '#576a7d'}] },
  { elementType: 'labels.text.stroke', stylers: [{color: '#ffffff'}, {weight: 3}] },
  { featureType: 'poi', elementType: 'labels', stylers: [{visibility: 'off'}] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{color: '#dceee0'}] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{color: '#e7efe8'}] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{color: '#ffffff'}] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{color: '#dce1e7'}] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{color: '#fcf3dd'}] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{visibility: 'off'}] },
  { featureType: 'water', elementType: 'geometry', stylers: [{color: '#bfddf1'}] },
  { featureType: 'transit.station', stylers: [{visibility: 'on'}] },
];

function clusterIcon(color: string, count: number) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38">' +
    '<circle cx="19" cy="19" r="17" fill="' + color + '" stroke="white" stroke-width="2"/>' +
    '<text x="19" y="23" text-anchor="middle" font-family="Arial" font-size="12" font-weight="bold" fill="white">' +
    count + '</text></svg>';
  return {url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), anchor: new google.maps.Point(19,19)};
}

const position = ([lat, lng]: Coordinate) => ({lat, lng});
type View = { map: google.maps.Map; popup: google.maps.InfoWindow };

export default function TransitGoogleView({
  model, points, currentPosition, focusPosition, mapInsets, onControlsReady, onUnavailable,
  onSelectDestination, onOpenNearby, onPickOrigin, onGoogleReady,
}: TransitExploreMapViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>();
  useEffect(() => {
    const container = host.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let instance: google.maps.Map | undefined;
    let popup: google.maps.InfoWindow | undefined;
    const fail = () => { if (!signal.aborted) onUnavailable(); };
    const unsubscribe = subscribeToGoogleMapsAuthFailure(fail);
    const timeout = window.setTimeout(fail, 11500);
    async function init() {
      if (signal.aborted) return;
      const response = await fetch('/api/maps/permit', {method: 'POST', headers: {'Content-Type':'application/json'},
        body: '{}', signal, cache: 'no-store'});
      const permit = response.ok && await response.json();
      if (!permit?.allowed || !permit.key || signal.aborted) return fail();
      const { maps } = await loadGoogleMaps(permit.key);
      if (signal.aborted) return;
      const map = new maps.Map(container, {
        center: position(TRANSIT_EXPLORE_CENTER), zoom: 11, maxZoom: 19, minZoom: 5, styles: soft,
        renderingType: google.maps.RenderingType.RASTER, disableDefaultUI: true,
        clickableIcons: false, gestureHandling: 'greedy', backgroundColor: '#f4f5f6',
      });
      instance = map;
      google.maps.event.addListenerOnce(map, 'tilesloaded', () => {
        if (signal.aborted) return;
        window.clearTimeout(timeout);
        popup = new maps.InfoWindow({ maxWidth: 272 });
        setView({ map, popup });
        onGoogleReady?.();
        onControlsReady({ zoomIn: () => map.setZoom((map.getZoom() ?? 11) + 1),
          zoomOut: () => map.setZoom((map.getZoom() ?? 11) - 1) });
      });
    }
    queueMicrotask(() => { void init().catch(fail); });
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
      unsubscribe();
      popup?.close();
      if (instance) google.maps.event.clearInstanceListeners(instance);
      onControlsReady(null);
      container.replaceChildren();
    };
  }, [onControlsReady, onUnavailable, onGoogleReady]);

  useEffect(() => {
    if (!view) return;
    const { map, popup } = view;
    const layer = new google.maps.Data({map});
    const clicks = new Map<google.maps.Data.Feature, () => void>();
    const draws: (() => void)[] = [];
    for (const key of Object.keys(TRANSIT_POINT_LAYERS) as (keyof typeof points)[]) {
      if (!points[key].length) continue;
      const pin = createTransitPointPin(key);
      if (!pin) continue;
      const icon = {url: pin.pin.toDataURL(), scaledSize: new google.maps.Size(24,29), anchor: new google.maps.Point(12,27)};
      const index = new Supercluster<TransitExplorePoint>({radius: 52, extent: 256, maxZoom: 16});
      index.load(points[key].map(point => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
        properties: point,
      })));
      const { label, color } = TRANSIT_POINT_LAYERS[key];
      draws.push(() => {
        const bounds = map.getBounds()?.toJSON();
        if (!bounds) return;
        const {west, south, east, north} = bounds;
        for (const {geometry, properties} of index.getClusters([west,south,east,north], Math.floor(map.getZoom() ?? 11))) {
          const [lng, lat] = geometry.coordinates;
          const coordinate = {lat, lng};
          const feature = layer.add({geometry: new google.maps.Data.Point(coordinate)});
          if ('cluster_id' in properties) {
            const {cluster_id, point_count} = properties;
            layer.overrideStyle(feature, { icon: clusterIcon(color, point_count), title: label + ' (' + point_count + ')' });
            clicks.set(feature, () => {
              popup.close();
              map.setCenter(coordinate);
              map.setZoom(index.getClusterExpansionZoom(cluster_id));
            });
          } else {
            layer.overrideStyle(feature, {icon, title: properties.name, zIndex: 2});
            clicks.set(feature, () => {
              const content = createTransitPointPopup(key, properties, (p) => { popup.close(); onSelectDestination(p); },
                (p) => { popup.close(); onOpenNearby(p); });
              popup.setContent(content);
              popup.setPosition(coordinate);
              popup.open({map, shouldFocus: false});
            });
          }
        }
      });
    }
    function update() {
      for (const feature of clicks.keys()) layer.remove(feature);
      clicks.clear();
      for (const draw of draws) draw();
    }
    update();
    const idle = map.addListener('idle', update);
    const click = layer.addListener('click', (event: google.maps.Data.MouseEvent) => clicks.get(event.feature)?.());
    const background = map.addListener('click', (event: google.maps.MapMouseEvent) => {
      popup.close();
      if (event.latLng) onPickOrigin?.([event.latLng.lat(), event.latLng.lng()]);
    });
    return () => { idle.remove(); click.remove(); background.remove(); layer.setMap(null); popup.close(); };
  }, [view, points, onSelectDestination, onOpenNearby, onPickOrigin]);

  useEffect(() => {
    if (!view || !model?.bounds) return;
    const {map, popup} = view;
    const layers: google.maps.Data[] = [];
    const overlays: google.maps.Polyline[] = [];
    const listeners: google.maps.MapsEventListener[] = [];
    const active = model.segments.some(s => s.highlighted);
    for (const segment of model.segments) {
      const { highlighted, dashed, dotted, color, coordinates } = segment;
      if (coordinates.length < 2) continue;
      const path = coordinates.map(position);
      const style = getTransitPathStyle({ size: 'full', highlighted, dashed, dotted, dimmed: active && !highlighted });
      for (const [line, strokeColor, offset] of [[style.casing, '#ffffff', 0], [style.route, color, 1]] as const) {
        overlays.push(new google.maps.Polyline({
          map, path, strokeColor, clickable: false, strokeWeight: line.weight, strokeOpacity: dashed || dotted ? 0 : line.opacity,
          zIndex: (highlighted ? 10 : 4) + offset,
          icons: dotted ? [{ icon: { path: google.maps.SymbolPath.CIRCLE, scale: line.weight / 2,
            fillColor: strokeColor, fillOpacity: line.opacity, strokeWeight: 0 }, offset: '0px', repeat: `${style.route.weight * 2}px` }]
            : dashed ? [{ icon: { path: 'M 0,-1 0,1', scale: 6, strokeColor, strokeOpacity: line.opacity,
            strokeWeight: line.weight }, offset: '6px', repeat: '22px' }] : undefined,
        }));
      }
    }
    for (const marker of model.markers) {
      const center = position(marker.coordinate);
      const role = marker.points[0].role;
      const color = role === 'origin' ? '#16805b' : role === 'destination' ? '#d94924' : '#25467d';
      const layer = new google.maps.Data({map});
      layer.add({geometry:new google.maps.Data.Point(center)});
      layer.setStyle({icon:{ path: google.maps.SymbolPath.CIRCLE, scale: marker.highlighted ? 10 : 7,
        fillColor: color, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 }, zIndex: 20, title: marker.points[0].name });
      listeners.push(layer.addListener('click', () => {
        popup.setContent(createTransitRoutePopup(marker));
        popup.setPosition(center);
        popup.open({map, shouldFocus:false});
      }));
      layers.push(layer);
    }
    const [sw,ne] = model.bounds;
    const fit = () => {
      if (sw[0] === ne[0] && sw[1] === ne[1]) {
        map.setCenter(position(sw)); map.setZoom(15);
      } else map.fitBounds({south:sw[0], west:sw[1], north:ne[0], east:ne[1]}, 36);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(map.getDiv());
    return () => {
      observer.disconnect();
      listeners.forEach(listener => listener.remove());
      [...layers, ...overlays].forEach(shape => shape.setMap(null));
      popup.close();
    };
  }, [view, model]);

  useEffect(() => {
    if (!view || !currentPosition) return;
    const { latitude: lat, longitude: lng, accuracy } = currentPosition;
    const point = new google.maps.Data({map: view.map});
    point.add({ geometry: new google.maps.Data.Point({lat,lng}) });
    point.setStyle({ icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#2563eb', fillOpacity: 1,
      strokeColor: '#fff', strokeWeight: 3 }, zIndex: 30 });
    const radius = new google.maps.Circle({ map: view.map, center: {lat,lng}, radius: Math.min(accuracy, 20000),
      clickable: false, strokeWeight: 1, strokeColor: '#2563eb', fillColor: '#2563eb', fillOpacity: 0.1 });
    return () => { point.setMap(null); radius.setMap(null); };
  }, [currentPosition, view]);
  useEffect(() => {
    if (!view || !focusPosition) return;
    view.map.setZoom(focusPosition.zoom ?? 15);
    view.map.panTo({lat: focusPosition.latitude, lng: focusPosition.longitude});
  }, [view, focusPosition]);

  // Keep Google's logo and attribution outside the planner's overlay panels.
  return <div className="absolute" style={{top:mapInsets.top, left:mapInsets.left, right:mapInsets.right, bottom:Math.max(0, mapInsets.bottom - 36)}}>
    <div ref={host} className="h-full w-full" data-map-engine="google" aria-label="Yol tarifi haritası" role="region" />
    {!view && <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-gray-600">Harita yükleniyor…</p>}
  </div>;
}
