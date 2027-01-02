'use client';

import type { InitialService } from '@/lib/maps/iett-link';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LngLat } from 'maplibre-gl';
import { ArrowUpRight, Crosshair, Navigation, X, Minus, Plus } from 'lucide-react';
import { useAppSelector } from '@/store/hooks';
import { createEngine } from '@/app/harita/ortakoy/map';
import { cityStyle } from '@/app/harita/ortakoy/city-style';
import { landmarkCenter } from '@/app/harita/ortakoy/istanbul';
import CitySymbols from '@/app/harita/ortakoy/CitySymbols';
import type { CityPlace } from '@/app/harita/ortakoy/places';
import type { Engine, Point } from '@/app/harita/ortakoy/engine-types';
import type { Selection } from '@/app/harita/ortakoy/service-route';
import type { Filters } from '@/app/harita/ortakoy/layers';
import type { TransitMapModel } from '@/lib/transit/map-model';
import type { FollowTarget } from '@/lib/transit/journey-follow';
import type { PlannerLocation } from '@/lib/transit/share-url';
import { getTransitMapPadding, type TransitExploreMapViewProps } from './transit-explore-map';
import {
  highlightPlace,
  plannerLayers,
  plotDirectory,
  plotNearbyAccess,
  plotPosition,
  plotJourneyTarget,
  arrangeJourneyLabels,
  plotRoute,
  type LiveView,
} from './istanbul-directions-layers';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/app/harita/ortakoy/pilot.css';
import './istanbul-directions.css';

const StopBoard = lazy(() => import('@/app/harita/ortakoy/StopBoard'));
const ServiceMap = lazy(() => import('@/app/harita/ortakoy/ServiceMap'));
const AuthModal = lazy(() => import('@/components/ui/AuthModal'));
type Props = TransitExploreMapViewProps & {
  filters: Filters;
  prepare: number;
  target?: FollowTarget;
  following: boolean;
  tilted: boolean;
  onTilt: (v: boolean) => void;
  selectedLocation?: PlannerLocation;
  originLocation?: PlannerLocation;
  onChooseOrigin: (value: PlannerLocation) => void;
  initialService?: InitialService;
  onDismissLine: () => void;
  onInspect: (close: (() => void) | null) => void;
};
const lngLat = (p: { latitude: number; longitude: number }): Point => [p.longitude, p.latitude];
function offsetFor(map: HTMLElement | null, insets: Props['mapInsets']): Point {
  if (!map) return [0, 0];
  const p = getTransitMapPadding(insets, map.clientWidth, map.clientHeight);
  return [(p.left - p.right) / 2, (p.top - p.bottom) / 2];
}

// Apply the very same framing before the first tile request and on later
// itinerary changes. Booting at a fixed city zoom first decodes an unrelated
// set of road and land-use tiles, only to discard them at the first fit.
function fitRoute(
  map: LiveView['map'],
  node: HTMLElement,
  bounds: NonNullable<TransitMapModel['bounds']>,
  mapInsets: Props['mapInsets'],
) {
  const offset = offsetFor(node, mapInsets);
  const [[s, w], [n, e]] = bounds;
  const padding = getTransitMapPadding(mapInsets, node.clientWidth, node.clientHeight, 42);
  const fit = map.cameraForBounds(
    [
      [w, s],
      [e, n],
    ],
    { padding, bearing: 0, maxZoom: 17.9 },
  );
  if (fit?.zoom !== undefined)
    map.jumpTo({
      center: [(w + e) / 2, (s + n) / 2],
      zoom: fit.zoom - 0.22,
      bearing: 0,
      pitch: map.getPitch() < 4 ? 0 : 34,
    });
  map.panBy([-offset[0], -offset[1]], { duration: 0 });
}

export default function IstanbulDirectionsView({
  filters,
  prepare,
  paused, neighborhood,
  target,
  following,
  camera,
  tilted,
  onTilt,
  model,
  points,
  selectedLocation,
  originLocation,
  currentPosition,
  focusPosition,
  mapInsets: fullInsets,
  onControlsReady,
  onUnavailable,
  onSelectDestination,
  onOpenNearby,
  onChooseOrigin,
  initialService,
  onDismissLine,
  onInspect,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [view, setView] = useState<LiveView | null>(null);
  useEffect(() => {
    if (view && neighborhood && !paused) return plotNearbyAccess(view, neighborhood);
  }, [view, paused, neighborhood]);
  const [place, setPlace] = useState<CityPlace | null>(null);
  const [trip, setTrip] = useState<Selection | null>(initialService ?? null);
  const [login, setLogin] = useState(false);
  const [retry, retryAuth] = useState(0);
  const { isAuthenticated, isLoading } = useAppSelector((s) => s.user);
  // The sheet is opaque. Exclude its covered part from the GL surface, while
  // keeping some overscan for rounded corners and the attribution strip.
  const crop = model && !place && !fullInsets.left ? Math.max(0, fullInsets.bottom - 72) : 0;
  const mapInsets = useMemo(() => ({ ...fullInsets, bottom: fullInsets.bottom - crop }), [fullInsets, crop]);
  const latest = useRef(mapInsets);
  const followingRef = useRef(following);
  const lineCenter = useRef(initialService?.center);
  const initialRoute = useRef(model?.bounds);
  const initial = useRef(selectedLocation);
  const restored = useRef<Props['focusPosition']>(null);
  const mountFocus = useRef(focusPosition);
  const focusedMap = useRef<LiveView['map'] | null>(null);
  const manual = useRef(false);
  const lastPreparation = useRef(prepare);
  const previous = useRef({ originLocation, selectedLocation, model, focusPosition });
  const inspecting = !!place || !!trip;
  const focusRequested = useRef(false);
  useLayoutEffect(() => {
    followingRef.current = following;
    latest.current = mapInsets;
  }, [mapInsets, following]);
  const open = useCallback((item: CityPlace) => {
    setTrip(null);
    if (lineCenter.current) {
      lineCenter.current = undefined;
      onDismissLine();
    }
    setPlace(item);
    engine.current?.focus(item.point, 17.4, true);
  }, [onDismissLine]);
  const close = useCallback(() => {
    setTrip(null);
    setPlace(null);
    if (initialService) {
      lineCenter.current = undefined;
      onDismissLine();
    }
  }, [initialService, onDismissLine]);
  useLayoutEffect(() => {
    if (!inspecting) return;
    onInspect(close);
    return () => onInspect(null);
  }, [inspecting, close, onInspect]);
  const back = useCallback(() => {
    if (initialService) { window.location.assign(initialService.href); return; }
    setTrip(null);
    if (place) engine.current?.focus(place.point, 17.4, true);
  }, [initialService, place]);
  useEffect(() => {
    const node = container.current!;
    restored.current = camera?.current ?? null;
    let closed = false;
    const fail = () => {
      if (!closed) onUnavailable();
    };
    const timeout = setTimeout(fail, 15000);
    try {
      if (!window.WebGL2RenderingContext) throw Error('WebGL2');
      // Start at the route overview instead of decoding the destination
      // neighbourhood before the first bounds fit.
      const bounds = initialRoute.current;
      const center: Point = bounds
        ? [(bounds[0][1] + bounds[1][1]) / 2, (bounds[0][0] + bounds[1][0]) / 2]
        : lineCenter.current ?? (initial.current ? lngLat(initial.current) : landmarkCenter);
      engine.current = createEngine(
        node,
        () => {},
        () => {
          manual.current = true;
        },
        () => clearTimeout(timeout),
        fail,
        onTilt,
        cityStyle(matchMedia('(pointer:coarse)').matches || node.clientWidth < 700),
        true,
        () => {},
        open,
        {
          center: restored.current ? lngLat(restored.current) : center,
          lineView: !!lineCenter.current && !bounds,
          // The mobile line view opens at a route overview. Don't parse a
          // whole neighbourhood at the first terminus only to evict it.
          zoom: restored.current?.zoom ?? (bounds ? 12 : lineCenter.current ? (node.clientWidth < 700 ? 10 : 12) : undefined),
          pitch: initialRoute.current ? 34 : lineCenter.current ? 28 : undefined,
          following: () => followingRef.current,
          offset: () => offsetFor(node, latest.current),
          frameRoute: bounds && !restored.current ? (map) => fitRoute(map, node, bounds, latest.current) : undefined,
          ready: (map) => {
            if (closed) return;
            const popup = plannerLayers();
            if (camera) {
              const saveView = () => {
                if (node.closest('[inert]')) return;
                const [dx, dy] = offsetFor(node, latest.current);
                const point = map.unproject([node.clientWidth / 2 + dx, node.clientHeight / 2 + dy]);
                camera.current = {
                  latitude: point.lat,
                  longitude: point.lng,
                  accuracy: 0,
                  zoom: map.getZoom(),
                };
              };
              map.on('moveend', saveView);
            }
            map.on('zoomstart', (e) => {
              if (e.originalEvent) manual.current = true;
            });
            setView({ map, popup });
            onControlsReady({
              zoomIn: () => {
                manual.current = true;
                engine.current?.zoom(0.85);
              },
              zoomOut: () => {
                manual.current = true;
                engine.current?.zoom(-0.85);
              },
            });
          },
        },
      );
    } catch {
      fail();
    }
    return () => {
      closed = true;
      clearTimeout(timeout);
      onControlsReady(null);
      engine.current?.destroy();
      engine.current = null;
      node.replaceChildren();
    };
  }, [onControlsReady, onUnavailable, onTilt, open, camera]);
  useEffect(() => {
    if (view) engine.current?.layers?.(filters, []);
  }, [filters, view, following]);
  useEffect(() => {
    if (view && view.map.getPitch() >= 4 !== tilted) engine.current?.tilt(tilted);
  }, [tilted, view]);
  useEffect(() => {
    if (view) return plotPosition(view, currentPosition, following && !trip);
  }, [view, currentPosition, following, trip]);
  useEffect(() => {
    if (view && following && !trip) return arrangeJourneyLabels(view, currentPosition, target?.coordinate);
  }, [view, following, trip, currentPosition, target?.coordinate]);
  const targetName = target?.name,
    targetKind = target?.label,
    targetPoint = target?.coordinate;
  useEffect(() => {
    if (view && !trip && targetName && targetPoint && targetKind)
      return plotJourneyTarget(view, targetName, targetKind, targetPoint);
  }, [view, trip, targetName, targetKind, targetPoint]);
  useEffect(() => {
    if (view) return plotRoute(view, trip ? null : model);
  }, [view, model, trip]);
  useEffect(() => {
    if (!view) return;
    // Keep selected services visible over a line. Leave the line only when
    // the rider explicitly starts another task from a pin.
    return plotDirectory(
      view,
      points,
      (destination) => {
        if (inspecting) close();
        onSelectDestination(destination);
      },
      (anchor) => {
        if (inspecting) close();
        onOpenNearby(anchor);
      },
      (point) => {
        if (!inspecting && !model) open({ name: 'Haritada seçilen nokta', category: 'Harita', point });
      },
    );
  }, [view, points, inspecting, model, onSelectDestination, onOpenNearby, open, close]);
  useEffect(() => {
    const prev = previous.current;
    if (prev.selectedLocation !== selectedLocation || prev.focusPosition !== focusPosition || model)
      restored.current = null;
    const clearing =
      (!model && !!prev.model) ||
      (prev.selectedLocation !== selectedLocation &&
        (!selectedLocation || selectedLocation === prev.originLocation)) ||
      (prev.originLocation && !originLocation);
    if (clearing) manual.current = true;
    if (
      model ||
      (focusPosition && prev.focusPosition !== focusPosition) ||
      (selectedLocation &&
        selectedLocation !== prev.selectedLocation &&
        selectedLocation !== prev.originLocation)
    ) {
      manual.current = false;
    }
    previous.current = { originLocation, selectedLocation, model, focusPosition };
  }, [model, selectedLocation, originLocation, focusPosition]);
  useEffect(() => {
    focusRequested.current = false;
  }, [selectedLocation]);
  useEffect(() => {
    if (!paused && following) manual.current = false;
  }, [paused, following]);
  useEffect(() => {
    // A parked surface receives a snapshot only on explicit intent to
    // switch. Fit without animation behind the chooser, never on idle GPS.
    if (!view || inspecting || (paused && prepare === lastPreparation.current)) return;
    const map = view.map;
    const frame = requestAnimationFrame(() => {
      const node = container.current;
      if (!node || (manual.current && !paused)) return;
      lastPreparation.current = prepare;
      if (map.getContainer().clientHeight !== map.transform.height) map.resize();
      const offset = offsetFor(node, mapInsets);
      const center =
        restored.current ?? (focusPosition && focusRequested.current ? focusPosition : selectedLocation);
      if (model?.bounds) {
        if (
          targetPoint &&
          currentPosition &&
          target?.meters != null &&
          target.meters <= 2500
        ) {
          const here = lngLat(currentPosition);
          const there: Point = [targetPoint[1], targetPoint[0]];
          const padding = getTransitMapPadding(mapInsets, node.clientWidth, node.clientHeight, 62);
          const zoom = map.cameraForBounds(
            [
              [Math.min(here[0], there[0]), Math.min(here[1], there[1])],
              [Math.max(here[0], there[0]), Math.max(here[1], there[1])],
            ],
            { padding, maxZoom: 17.2, bearing: 0 },
          )?.zoom;
          const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          const goal: Point = [(here[0] + there[0]) / 2, (here[1] + there[1]) / 2];
          // Stop-to-stop tracking should not cross a tile zoom boundary
          // on every GPS fix. Always zoom out if both pins no longer fit.
          const fit = Math.min(17, zoom ?? 16) - 0.28;
          const current = map.getZoom();
          const zoomLevel = current >= 15 && current <= fit && fit - current < 1.3 ? current : fit;
          const reframe = Math.abs(zoomLevel - map.getZoom()) > 0.65 || map.getCenter().distanceTo(LngLat.convert(goal)) > 350;
          const projected = map.project(goal);
          const dx = projected.x - node.clientWidth / 2 - offset[0];
          const dy = projected.y - node.clientHeight / 2 - offset[1];
          // Keep the markers live but ignore sub-street GPS jitter.
          if (zoomLevel === current && Math.max(Math.abs(dx), Math.abs(dy)) < 12 && map.getBearing() === 0) return;
          map.easeTo({
            center: goal,
            zoom: zoomLevel,
            bearing: 0,
            pitch: map.getPitch() < 4 ? 0 : 34,
            offset,
            duration: paused || reduced || reframe ? 0 : 240,
          });
          return;
        }
        fitRoute(map, node, model.bounds, mapInsets);
      } else {
        map.easeTo({
          center: center ? lngLat(center) : landmarkCenter,
          zoom: restored.current?.zoom ?? (center === focusPosition
            ? (focusPosition?.preserveZoom ? map.getZoom() : focusPosition?.zoom ?? 16.5) : 16.7),
          offset,
          duration: 0,
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [
    view,
    model,
    selectedLocation,
    mapInsets,
    inspecting,
    prepare,
    paused,
    focusPosition,
    currentPosition,
    targetPoint,
    targetKind,
    target?.meters,
  ]);
  useEffect(() => {
    if (!view || !focusPosition || (restored.current && focusPosition === mountFocus.current)) return;
    focusRequested.current = true;
    view.popup.remove();
    view.map.easeTo({
      center: lngLat(focusPosition),
      zoom: focusPosition.preserveZoom && focusedMap.current === view.map ? view.map.getZoom() : focusPosition.zoom ?? 16.5,
      offset: offsetFor(container.current, latest.current),
      duration: 0,
    });
    focusedMap.current = view.map;
  }, [view, focusPosition]);
  const chosen = trip
    ? undefined
    : (place?.point ?? (!model && selectedLocation ? lngLat(selectedLocation) : undefined));
  const x = chosen?.[0],
    y = chosen?.[1];
  useEffect(() => {
    if (view && x != null && y != null) return highlightPlace(view, [x, y]);
  }, [view, x, y]);
  const choice = place ? { name: place.name, latitude: place.point[1], longitude: place.point[0] } : null;
  const title = place?.stopCode ? 'Durak ' + place.stopCode : place?.category;
  return (
    <div
      className="hu22 hu-directions"
      data-inspecting={inspecting}
      data-map-engine="istanbul"
      data-following={following && !inspecting}
      data-ready={!!view}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !login) {
          if (trip) back();
          else close();
        }
      }}
    >
      <div
        ref={container}
        className="hu22-map"
        style={crop ? { bottom: crop } : undefined}
        data-active-stop={place?.stopCode}
        data-choice={chosen ? Math.round(chosen[0] * 1e5) + ',' + Math.round(chosen[1] * 1e5) : undefined}
        aria-label="İstanbul ulaşım haritası"
      />
      <CitySymbols />
      {!view && (
        <p className="hu22-load" role="status">
          İstanbul haritası yükleniyor…
        </p>
      )}
      {inspecting && (
        <div className="hu-inspect-tools">
          <button type="button" onClick={() => onTilt(!tilted)}>
            {tilted ? '2B' : '3B'}
          </button>
          <button type="button" aria-label="Yakınlaştır" onClick={() => engine.current?.zoom(0.85)}>
            <Plus size={18} />
          </button>
          <button type="button" aria-label="Uzaklaştır" onClick={() => engine.current?.zoom(-0.85)}>
            <Minus size={18} />
          </button>
        </div>
      )}
      {trip && view ? (
        <Suspense
          fallback={
            <p role="status" className="hu22-load">
              Hat yükleniyor…
            </p>
          }
        >
          <ServiceMap
            selection={trip}
            fromDetail={Boolean(initialService)}
            engine={engine}
            enabled={isAuthenticated}
            loadingSession={isLoading}
            onLogin={() => setLogin(true)}
            retry={retry}
            close={close}
            back={back}
          />
        </Suspense>
      ) : (
        place &&
        choice && (
          <section
            className="hu22-place-card hu22-surface"
            aria-label={place.stopCode ? 'Seçilen durak' : 'Seçilen yer'}
          >
            <button
              type="button"
              aria-label="Yer bilgisini kapat"
              className="hu22-place-close"
              onClick={close}
            >
              <X size={20} />
            </button>
            {place.platforms ? (
              <select
                aria-label="Bu konumdaki duraklar"
                className="hu22-platforms"
                value={place.stopCode}
                onChange={(e) => {
                  const candidate = place.platforms?.find((s) => s.code === e.target.value);
                  if (candidate) setPlace({ ...place, name: candidate.name, stopCode: candidate.code });
                }}
              >
                {place.platforms.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <small>{title}</small>
            )}
            <h2>{place.name}</h2>
            {place.stopCode && (
              <Suspense fallback={<small role="status">Durak bilgisi alınıyor…</small>}>
                <StopBoard
                  key={[place.stopCode, isAuthenticated, retry].join(':')}
                  name={place.name}
                  code={place.stopCode}
                  retry={retry}
                  enabled={isAuthenticated}
                  loadingSession={isLoading}
                  linkBase=""
                  onLogin={() => setLogin(true)}
                  onRoute={setTrip}
                />
              </Suspense>
            )}
            <div className="hu22-actions">
              <button
                type="button"
                onClick={() => {
                  close();
                  onChooseOrigin(choice);
                }}
              >
                <Crosshair size={15} />
                Başlangıç
              </button>
              <button
                type="button"
                className="hu22-primary"
                onClick={() => {
                  close();
                  onSelectDestination({ ...choice, id: place.stopCode ?? 'map-point' });
                }}
              >
                <Navigation size={16} />
                Yol Tarifi
              </button>
            </div>
            {place.href && (
              <a className="hu-guide" href={place.href}>
                Nasıl Gidilir? <ArrowUpRight size={16} />
              </a>
            )}
          </section>
        )
      )}
      <div className="hu22-credits">
        Protomaps ·{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
          © OpenStreetMap
        </a>{' '}
        ·{' '}
        <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener">
          Overture
        </a>{' '}
        · İETT
        {model && (
          <>
            {' '}
            ·{' '}
            <a href="https://www.mapbox.com/about/maps/" rel="noopener" target="_blank">
              © Mapbox
            </a>
          </>
        )}
      </div>
      {/* Isolate the account form from the map's button styles and stacking context. */}
      {login && createPortal(
        <Suspense>
          <AuthModal
            isOpen
            onClose={() => setLogin(false)}
            onSignedIn={() => {
              setLogin(false);
              retryAuth((i) => i + 1);
            }}
          />
        </Suspense>,
        document.body,
      )}
    </div>
  );
}
