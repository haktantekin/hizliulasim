'use client';

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { GoogleLine } from './google-service-engine';
import Supercluster from 'supercluster';
import './istanbul-directions.css';
import { routeCamera, trackingCamera } from './google-tracking-camera';
import { placeJourneyLabel } from './google-journey-labels';
import { loadGoogleBaseMap, subscribeToGoogleMapsAuthFailure } from '../bus/google-maps-loader';
import { drawGoogleJourney, googleLocation } from './google-journey-overlay';
import { plotGoogleAccess } from './google-nearby-access';
import type { Coordinate } from '@/lib/transit/contracts';
import { createTransitPointPin, createTransitPointPopup, TRANSIT_EXPLORE_CENTER,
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
const GoogleServiceMap = lazy(() => import('./GoogleServiceMap'));

export default function TransitGoogleView({
  model: itinerary, points, paused, currentPosition, focusPosition, mapInsets, camera, selectedLocation: selected, journeyTarget, following, onControlsReady, onUnavailable,
  onSelectDestination, onOpenNearby, onPickOrigin, onGoogleReady, service, neighborhood,
}: TransitExploreMapViewProps & { service?: GoogleLine }) {
  const host = useRef<HTMLDivElement>(null);
  const model = service ? null : itinerary;
  const selectedLocation = service ? undefined : selected;
  const followBounds = !!(!service && following && currentPosition && journeyTarget && journeyTarget.meters != null &&
    journeyTarget.meters <= 2500);
  const initialFollow = useRef(followBounds && currentPosition && journeyTarget ? {
    from: {lat: currentPosition.latitude, lng: currentPosition.longitude},
    to: position(journeyTarget.coordinate), near: (journeyTarget.meters ?? 0) < 55,
  } : null);
  const initialSelection = useRef(selectedLocation);
  const initialFocus = useRef(focusPosition);
  const focusedMap = useRef<google.maps.Map | null>(null);
  const restored = useRef(false);
  const [view, setView] = useState<View>();
  useEffect(() => {
    if (view && neighborhood && !paused) return plotGoogleAccess(view.map, neighborhood);
  }, [view, paused, neighborhood]);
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
      const { maps } = await loadGoogleBaseMap(permit.key);
      if (signal.aborted) return;
      // Maps evaluation and construction both touch styles. Let the
      // browser present the menu close and SDK work before creating tiles.
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (signal.aborted) return;
      const saved = camera?.current;
      restored.current = !!saved;
      const aim = saved ?? initialSelection.current;
      const first = initialFollow.current && trackingCamera(initialFollow.current, container.clientWidth, container.clientHeight);
      const map = new maps.Map(container, {
        center: first?.center ?? (aim ? { lat: aim.latitude, lng: aim.longitude } : position(TRANSIT_EXPLORE_CENTER)),
        zoom: first?.zoom ?? (aim ? Math.round((saved?.zoom ?? 16) + 1) : 11), maxZoom: 19, minZoom: 5, styles: soft,
        renderingType: google.maps.RenderingType.RASTER, disableDefaultUI: true,
        clickableIcons: false, gestureHandling: 'greedy', backgroundColor: '#f4f5f6',
      });
      instance = map;
      if (camera) map.addListener('idle', () => {
        const center = map.getCenter();
        if (center && !signal.aborted && !container.closest('[inert]')) camera.current = {
          latitude: center.lat(), longitude: center.lng(), accuracy: 0, zoom: (map.getZoom() ?? 12) - 1,
        };
      });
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
  }, [onControlsReady, onUnavailable, onGoogleReady, camera]);

  useEffect(() => {
    if (!view) return;
    const { map, popup } = view;
    const enabled = (Object.keys(TRANSIT_POINT_LAYERS) as (keyof typeof points)[]).filter(key => points[key].length);
    if (!enabled.length) {
      const click = map.addListener('click', (event: google.maps.MapMouseEvent) => {
        popup.close();
        if (event.latLng) onPickOrigin?.([event.latLng.lat(), event.latLng.lng()]);
      });
      return () => click.remove();
    }
    const layer = new google.maps.Data({map});
    const clicks = new Map<google.maps.Data.Feature, () => void>();
    const draws: (() => void)[] = [];
    for (const key of enabled) {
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
    const route = drawGoogleJourney(map, popup, model);
    const [sw, ne] = model.bounds;
    const root = map.getDiv();
    const fit = () => {
      const frame = routeCamera(position(sw), position(ne), root.clientWidth, root.clientHeight);
      if (frame) map.moveCamera(frame);
    };
    const observer = new ResizeObserver(fit);
    if (!followBounds) observer.observe(root);
    return () => {
      observer.disconnect();
      route.setMap(null);
      popup.close();
    };
  }, [view, model, followBounds]);

  const location = useRef<ReturnType<typeof googleLocation> | null>(null);
  useEffect(() => {
    if (!view) return;
    const dot = googleLocation(view.map);
    location.current = dot;
    return () => { location.current = null; dot.remove(); };
  }, [view]);
  useEffect(() => {
    location.current?.update(currentPosition);
  }, [currentPosition, view]);
  useEffect(() => {
    if (!view || !focusPosition || (restored.current && initialFocus.current === focusPosition)) return;
    // Several fixes can arrive before the first tile. Only keep the zoom
    // after this map has applied a location, never its initial city view.
    if (!focusPosition.preserveZoom || focusedMap.current !== view.map) view.map.setZoom(focusPosition.zoom ?? 15);
    focusedMap.current = view.map;
    view.map.panTo({lat: focusPosition.latitude, lng: focusPosition.longitude});
  }, [view, focusPosition]);

  useEffect(() => {
    if (!view || !selectedLocation || model || selectedLocation === initialSelection.current) return;
    view.map.setZoom(17);
    view.map.panTo({lat: selectedLocation.latitude, lng: selectedLocation.longitude});
  }, [view, selectedLocation, model]);

  // Plain DOM overlays avoid an extra Maps library or map ID. Keep the
  // destination visible when changing basemaps before a route is requested.
  useEffect(() => {
    if (!view || paused) return;
    const { map } = view;
    const overlay = new google.maps.OverlayView();
    const root = map.getDiv();
    const section = root.closest('section');
    const obstacles = Array.from(section?.querySelectorAll<HTMLElement>('[data-map-obstacle]') ?? []);
    const labels: { at: google.maps.LatLng; node: HTMLDivElement; below: boolean }[] = [];
    const targetBelow = !!(currentPosition && journeyTarget && journeyTarget.coordinate[0] < currentPosition.latitude);
    function label(at: google.maps.LatLngLiteral, name: string, title: string, current = false) {
      const node = document.createElement('div');
      node.className = 'hu-google-label' + (current ? ' hu-google-here' : '');
      const heading = document.createElement('small');
      heading.textContent = title;
      node.append(heading, name);
      labels.push({ at: new google.maps.LatLng(at), node, below: current ? !targetBelow : targetBelow });
    }
    if (following && journeyTarget) label(position(journeyTarget.coordinate), journeyTarget.name, journeyTarget.label);
    else if (!model && selectedLocation) label({ lat: selectedLocation.latitude, lng: selectedLocation.longitude }, selectedLocation.name, '');
    if (following && currentPosition) label({lat: currentPosition.latitude, lng: currentPosition.longitude}, 'Buradasın', '', true);
    if (!labels.length) return;

    const place = () => {
      const projection = overlay.getProjection();
      if (!projection || !labels[0].node.isConnected) return;
      const bounds = root.getBoundingClientRect();
      const avoid = obstacles.map(el => el.getBoundingClientRect()).filter(r => r.height).map(r => ({
        x: r.left - bounds.left, y: r.top - bounds.top, width: r.width, height: r.height,
      }));
      const viewport = {width: bounds.width, height: bounds.height - 24};
      const locations = labels.map(({at}) => projection.fromLatLngToContainerPixel(at));
      for (const pin of locations) if (pin) avoid.push({x:pin.x-9, y:pin.y-9, width:18, height:18});
      const sizes = labels.map(({node}) => ({width:node.offsetWidth, height:node.offsetHeight}));
      labels.forEach(({node,at,below},i) => {
        const pin = locations[i];
        const origin = projection.fromLatLngToDivPixel(at);
        const spot = pin && origin && placeJourneyLabel(pin, sizes[i], viewport, avoid, below);
        node.style.visibility = spot ? 'visible' : 'hidden';
        if (!spot || !pin || !origin) return;
        avoid.push(spot);
        if (node.dataset.side !== spot.side) node.dataset.side = spot.side;
        node.style.left = origin.x + spot.x - pin.x + 'px';
        node.style.top = origin.y + spot.y - pin.y + 'px';
        node.style.setProperty('--pin-x', Math.max(10,Math.min(spot.width-10,pin.x-spot.x))+'px');
      });
    };
    const layout = new ResizeObserver(place);
    overlay.onAdd = () => {
      for (const {node} of labels) {
        overlay.getPanes()?.floatPane.append(node);
        layout.observe(node);
      }
      for (const el of obstacles) layout.observe(el);
    };
    overlay.draw = place;
    overlay.onRemove = () => labels.forEach(({node}) => node.remove());
    overlay.setMap(map);
    const idle = map.addListener('idle', place);
    let observer: ResizeObserver | undefined;
    if (followBounds && currentPosition && journeyTarget) {
      const pair = {
        from: {lat: currentPosition.latitude, lng: currentPosition.longitude},
        to: position(journeyTarget.coordinate),
        near: (journeyTarget.meters ?? 0) < 55,
      };
      observer = new ResizeObserver(() => {
        const next = trackingCamera(pair, root.clientWidth, root.clientHeight);
        if (!next) return;
        const center = map.getCenter();
        const current = map.getZoom();
        // Avoid bouncing between different sets of raster tiles as the
        // rider reaches a stop. Zoom out immediately to keep both pins.
        if (current == null || next.zoom < current || next.zoom-current > 1) map.moveCamera(next);
        else {
          const drift = 12 * 360 / (256 * 2 ** current);
          if (!center || Math.abs(center.lat()-next.center.lat) > drift * .7 ||
              Math.abs(center.lng()-next.center.lng) > drift) map.panTo(next.center);
        }
      });
      observer.observe(root);
    }
    return () => {
      observer?.disconnect();
      layout.disconnect();
      idle.remove();
      overlay.setMap(null);
    };
  }, [view, paused, currentPosition, selectedLocation, journeyTarget, following, followBounds, model]);

  // Keep Google's logo and attribution outside the planner's overlay panels.
  return <div className="absolute" style={service ? { inset: 0 } : {top:mapInsets.top, left:mapInsets.left, right:mapInsets.right, bottom:Math.max(0, mapInsets.bottom - 36)}}>
    <div ref={host} style={{contain: 'layout paint', visibility: view ? 'visible' : 'hidden'}}
      className={service ? 'hu-google-line-map' : 'h-full w-full'} data-map-engine="google" aria-label="Yol tarifi haritası" role="region" />
    {view && service && <Suspense fallback={<p role="status">Hat yükleniyor…</p>}>
      <GoogleServiceMap map={view.map} service={service} />
    </Suspense>}
    {!view && <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-gray-600">Harita yükleniyor…</p>}
  </div>;
}
