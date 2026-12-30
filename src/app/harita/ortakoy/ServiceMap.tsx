import { useAppSelector } from '@/store/hooks';
import { vehicleUrl } from './line-start';
import { memo, useCallback, useState, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import {
  ArrowLeft,
  BusFront,
  ChevronDown,
  ChevronUp,
  List,
  LocateFixed,
  MapPin,
  Maximize,
  Radio,
  RotateCw,
  X,
} from 'lucide-react';
import { directionLabel as label } from '../../../lib/transit/stop-directions';
import { clock } from './clock';
import { detailZoom, groupPins, movingPinZoom, pinLocation, pinZoom, type PinGroup } from './service-pins';
import groves from './groves.json';
import type { Engine, Point } from './engine-types';
import { loadRoute, routeFleet, type ServiceRoute, type Selection } from './service-route';
import { useVehicleFeed } from './use-line';
import { useLineSelection } from './LineSelection';
import LiveMapLogin from './LiveMapLogin';
import { useStopArrivals } from './use-stop-arrivals';
import { lineArrivals, type BoardLine } from './stop-board';
import type { MovingPin } from './line-symbols';
import type { Vehicle } from './vehicles';

export type ServiceEngine = Pick<Engine,
  'project' | 'projectPins' | 'zoomLevel' | 'animating' | 'trace' | 'overview' | 'focus' | 'primeStops'> & {
  trackVehicle?(point: Point): void;
  movingPins?(positions: MovingPin[], bottom: number): boolean;
};

type Props = {
  selection: Selection;
  fromDetail?: boolean;
  engine: RefObject<ServiceEngine | null>;
  enabled: boolean;
  retry: number;
  loadingSession?: boolean;
  onLogin?: () => void;
  back: () => void;
  close: () => void;
};

// Resolve the active engine at tap time, even if the same list survives
// a map switch.
function focusLinePoint(engine: Props['engine'], point: Point) {
  engine.current?.focus(point, 16.7, true);
}

// Marker nodes and their world coordinates change on React commits, not
// during a pan. Keep the frame loop free of DOM queries and string parsing.
function collectPins(surface: HTMLElement) {
  return Array.from(surface.querySelectorAll<HTMLElement>('[data-x]'), (el) => ({
    ...pinLocation([Number(el.dataset.x), Number(el.dataset.y)]),
    el,
    text: el.querySelector('span'),
    active: el.ariaPressed === 'true',
    terminal: el.classList.contains('end') || el.classList.contains('origin'),
    title: el.querySelector('span')?.textContent || '',
    count: Number(el.dataset.count || 1),
    bus: el.classList.contains('hu22-ride'),
    group: el.classList.contains('hu22-count'),
    screenX: NaN,
    screenY: NaN,
    shown: !el.hidden,
  }));
}

// At street level a selection changes just the old and new stop. Keep
// every other button, including its accessible name and click handler.
type StopProps = {
  route: ServiceRoute;
  i: number;
  active: boolean;
  choose: (i: number) => void;
};

const StopPin = memo(function StopPin({ route, i, active, choose }: StopProps) {
  const s = route.stops[i];
  const end = i === 0 || i === route.stops.length - 1;
  return (
    <button
      type="button"
      className={'hu22-call' + (i === route.anchor ? ' origin' : '') + (end ? ' end' : '')}
      data-x={s.point[0]}
      data-y={s.point[1]}
      data-code={s.code}
      onClick={() => choose(i)}
      tabIndex={-1}
      aria-pressed={active}
      aria-label={i + 1 + '. durak ' + label(s.name)}
    >
      <i />
      {(active || end) && (
        <span>
          {active && <MapPin size={13} />}
          {label(s.name)}
        </span>
      )}
    </button>
  );
});

const StopRow = memo(function StopRow({ route, i, active, choose }: StopProps) {
  const s = route.stops[i];
  return (
    <button aria-current={active} onClick={() => choose(i)}>
      <b>{i + 1}</b>
      <span>
        {label(s.name)}
        {active && <small>Seçtiğin durak</small>}
      </span>
      <small>{s.code}</small>
    </button>
  );
});

const Pins = memo(function Pins({
  route,
  engine,
  vehicles,
  active,
  focusedBus,
  choose,
  inspect,
}: {
  route: ServiceRoute;
  engine: Props['engine'];
  vehicles: Vehicle[];
  active: number;
  focusedBus: number;
  choose: (i: number) => void;
  inspect: (v: Vehicle) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(12);
  const level = useRef(12);
  const motionBottom = useRef<number | null>(null);
  const markers = useRef<ReturnType<typeof collectPins> | null>(null);
  // Detail groups are always singletons, independent of the selection.
  const keepStop = zoom >= detailZoom ? -1 : active;
  const keepBus = zoom >= detailZoom ? -1 : focusedBus;
  const stops = useMemo(() => groupPins(route.stops.map(s => s.point), zoom, 34,
    [0, keepStop, route.anchor, route.stops.length - 1]), [route, keepStop, zoom]);
  const buses = useMemo(() => groupPins(vehicles.map(v => v.point), zoom, 52, [keepBus]), [vehicles, keepBus, zoom]);
  function expand(group: PinGroup) {
    engine.current?.focus(group.point, group.expandTo, true);
  }
  function redraw(map: ServiceEngine | null) {
    const surface = root.current;
    if (!map || !surface) return;
    const next = pinZoom(map.zoomLevel?.() ?? 15);
    const displayZoom = movingPinZoom(level.current, next, !!map.animating?.());
    if (displayZoom !== level.current) {
      level.current = displayZoom;
      setZoom(displayZoom);
    }
    // Active camera frames use cached marker coordinates and panel bounds.
    // Read layout again on React commits, panel resize or the first still frame.
    if (map.movingPins && motionBottom.current !== null && markers.current && map.projectPins) {
      map.projectPins(markers.current);
      if (map.movingPins(markers.current, motionBottom.current)) return;
    }
    motionBottom.current = null;
    const planner = !!surface.closest('.hu-directions');
    const viewport = map.movingPins ? surface.parentElement! : surface;
    const w = viewport.clientWidth,
      h = viewport.clientHeight;
    const panel = surface.nextElementSibling;
    const googleLine = !!surface.closest('.hu-google-line');
    // At street level only a handful of buses are visible. Composite their
    // icons independently instead of repainting the pin surface on each drag.
    const compact = !!map.movingPins;
    const nearby = planner && !googleLine && w <= 750 && next >= detailZoom;
    const bottom = googleLine ? h - 22
      : w <= 750 && h > 460 && panel instanceof HTMLElement ? panel.offsetTop : h;
    const lastVisible = compact ? Math.min(bottom+32,h) : h+55;
    const positions = markers.current ??= collectPins(surface);
    if (map.projectPins) map.projectPins(positions);
    else for (const pin of positions) Object.assign(pin, map.project(pin.point));
    // Animated pins are drawn on the map. Restore hit targets and the
    // accessible labels on the very first stationary frame.
    if (map.movingPins?.(positions, bottom)) {
      motionBottom.current = bottom;
      if (surface.style.visibility !== 'hidden') surface.style.visibility = 'hidden';
      return;
    }
    if (surface.style.visibility === 'hidden') surface.style.visibility = '';
    // Read the three labels before moving the pins. Keep the tapped stop
    // legible even when a vehicle or the zoom controls cover a terminus.
    const labels = [];
    const obstacles: { x: number; y: number; r: number; b: number }[] = [];
    for (const { x, y, active, bus, group, text } of positions) {
      if (x < -45 || y < -45 || x > w + 45 || y > lastVisible) continue;
      if (text && x >= 0 && x <= w && y >= 0 && y <= h)
        labels.push({ x, y, text, active, width: text.offsetWidth, height: text.offsetHeight });
      if (bus) obstacles.push({ x, y: y - 20, r: 24, b: 19 });
      else if (group) obstacles.push({ x, y: y + 21, r: 15, b: 15 });
    }
    labels.sort((a, b) => Number(b.active) - Number(a.active));
    for (const { text, x, y, width, height, active } of labels) {
      const r = width / 2,
        b = height / 2;
      const cx = Math.max(6 + r, Math.min(w - r - 6, x));
      const gap = 14 + b;
      const offsets = active ? [gap, -gap, gap + 34, -gap - 38, gap + 65, -gap - 70] : [-gap, gap, -gap - 38, gap + 34, -gap - 70, gap + 65];
      const dy = offsets.find(
        (d) =>
          y + d - b > 65 &&
          y + d + b < bottom - 4 &&
          (planner || !(cx + r > w - 58 && y + d > h - 440 && y + d < h - 180)) &&
          !obstacles.some((q) => Math.abs(q.x - cx) < r + q.r + 3 && Math.abs(q.y - y - d) < b + q.b + 4),
      );
      const hidden = dy === undefined && !active ? 'hidden' : '';
      if (text.style.visibility !== hidden) text.style.visibility = hidden;
      const cy = googleLine && dy === undefined && active && y >= 0 && y < bottom
        ? Math.max(65 + b, Math.min(y + gap, bottom - b - 4))
        : y + (dy ?? gap);
      const tx = cx - x, ty = cy - y - (active ? gap : -12 - b);
      const translated = (compact ? Math.round(tx) : tx) + 'px ' + (compact ? Math.round(ty) : ty) + 'px';
      if (text.style.translate !== translated) text.style.translate = translated;
      obstacles.push({ x: cx, y: cy, r, b });
    }
    for (const pin of positions) {
      const { el, x, y } = pin;
      const shown = x >= -45 && y >= -45 && x <= w + 45 && y <= lastVisible;
      if (pin.shown !== shown) {
        el.hidden = !shown;
        pin.shown = shown;
      }
      if (!shown) continue;
      const px = Math.round(x), py = Math.round(y);
      if (pin.screenX === px && pin.screenY === py) continue;
      pin.screenX = px;
      pin.screenY = py;
      if (compact) {
        el.style.translate = px + 'px ' + py + 'px';
        continue;
      }
      el.style.transform = nearby && pin.bus
        ? 'translate3d(' + px + 'px,' + py + 'px,0)'
        : 'translate(' + px + 'px,' + py + 'px)';
    }
  }
  // Rebuild coordinates only if the rendered groups changed. Otherwise
  // only the two selection labels can have changed on this React commit.
  useLayoutEffect(() => {
    markers.current = null;
  }, [stops, buses]);
  const previousActive = useRef(active);
  useLayoutEffect(() => {
    const previous = previousActive.current;
    previousActive.current = active;
    // With no clusters, stop buttons precede vehicles in route order.
    if (zoom < detailZoom || !markers.current || previous === active) return;
    for (const index of [previous, active]) {
      const pin = markers.current[index];
      if (!pin || pin.bus) continue;
      const text = pin.el.querySelector('span');
      markers.current[index] = { ...pin, active: index === active, text, title: text?.textContent || '' };
    }
  }, [active, zoom]);
  useLayoutEffect(() => {
    const map = engine.current;
    const end = map?.trace?.(route.path, !route.roadId, () => redraw(map), route.stops);
    const panel = root.current?.nextElementSibling;
    map?.overview?.(route.path, panel instanceof HTMLElement ? panel.offsetTop : undefined);
    const resize = panel && new ResizeObserver(() => {
      motionBottom.current = null;
      redraw(map);
    });
    if (panel) resize?.observe(panel);
    return () => {
      resize?.disconnect();
      end?.();
    };
  }, [route, engine]);
  useLayoutEffect(() => {
    const map = engine.current;
    // The compact camera already calls redraw in its next frame. Measuring
    // the just-closed panel here would force a second layout before paint.
    if (map?.movingPins && map.animating?.()) {
      motionBottom.current = null;
      return;
    }
    redraw(map);
  });
  return (
    <div className="hu22-trace" ref={root} aria-label="Hat üzerindeki durak ve araçlar">
      {stops.map(group => {
        const i = group.members[0];
        if (group.members.length > 1) return (
          <button
            key={'stops-' + i}
            type="button"
            className="hu22-call hu22-count"
            data-x={group.point[0]}
            data-y={group.point[1]}
            data-count={group.members.length}
            aria-label={group.members.length + ' durak, yakınlaştır'}
            onClick={() => expand(group)}
          >
            {group.members.length}
          </button>
        );
        return <StopPin key={i} route={route} i={i} active={i === active} choose={choose} />;
      })}
      {buses.map(group => {
        const v = vehicles[group.members[0]];
        const count = group.members.length;
        return (
          <button
            key={'bus-' + v.id}
            type="button"
            className={'hu22-ride' + (count > 1 ? ' hu22-fleet' : '')}
            data-x={group.point[0]}
            data-y={group.point[1]}
            data-count={count}
            onClick={() => count > 1 ? expand(group) : inspect(v)}
            aria-label={count > 1 ? count + ' canlı araç, yakınlaştır' : 'Araç ' + v.id + ' · ' + clock(v.time)}
          >
            <BusFront size={count > 1 ? 16 : 20} strokeWidth={2.6} />
            {count > 1 && <b>{count}</b>}
          </button>
        );
      })}
    </div>
  );
});
function compactMapMoving(engine: Props['engine']) {
  const map = engine.current;
  return !!map?.movingPins && !!map.animating?.();
}

function StopEstimates({ code, line, retry, onLogin, engine }: Pick<Props, 'retry' | 'onLogin' | 'engine'> & {
  code: string;
  line: BoardLine;
}) {
  const [attempt, refresh] = useState(0);
  const moving = useCallback(() => compactMapMoving(engine), [engine]);
  const { live, rows, reset } = useStopArrivals(code, true, retry, attempt, moving);
  const arrivals = rows && lineArrivals(rows, line);
  if (live === 'auth' && onLogin) return <LiveMapLogin onLogin={onLogin} />;
  return (
    <div className="hu22-estimates" role="status">
      <Radio size={15} aria-hidden />
      {live === null ? (
        <span>Durak tahmini alınıyor…</span>
      ) : !arrivals ? (
        <button type="button" onClick={() => { reset(); refresh((n) => n + 1); }}>
          Tahmin alınamadı. Tekrar dene <RotateCw size={14} />
        </button>
      ) : arrivals.length ? (
        <>
          <span>{line.lineCode} · Canlı tahmin</span>
          <strong>{arrivals.slice(0, 3).map((v) => v.minutes ? v.minutes + ' dk' : 'Şimdi').join(' · ')}</strong>
        </>
      ) : (
        <span>{line.lineCode} için bu durakta canlı tahmin yok.</span>
      )}
    </div>
  );
}

const emptyMessages = {
  auth: 'Canlı konumlar için giriş yap',
  loading: 'Araçlar aranıyor…',
  offline: 'Canlı konum alınamadı',
  stale: 'Konum verisi güncel değil',
};
export default function ServiceMap({
  selection,
  fromDetail,
  engine,
  enabled,
  retry,
  loadingSession,
  onLogin,
  back,
  close,
}: Props) {
  const [data, setData] = useState<ServiceRoute | null | 'error'>(null);
  const [attempt, refresh] = useState(0);
  const [liveAttempt, retryLive] = useState(0);
  const [picked, pick] = useLineSelection(fromDetail);
  const [open, setOpen] = useState<'stops' | 'vehicles' | null>(fromDetail && !picked ? 'stops' : null);
  const restore = useRef(!!picked);
  const vehicle = picked?.vehicle ?? null;
  const title = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const busList = useRef<HTMLDivElement>(null);
  const route = data && data !== 'error' ? data : null;
  const chosen = picked?.stop != null && route?.stops[picked.stop] ? picked.stop : null;
  const session = useAppSelector(({ user }) => fromDetail && user.isAuthenticated && !user.isLoading ? user.user : undefined);
  const feed = useVehicleFeed(
    enabled && !loadingSession,
    vehicleUrl(selection.lineCode),
    retry + liveAttempt,
    session ?? undefined,
  );
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(() => controller.abort(), 15000);
    loadRoute('/harita-data/iett/' + groves.iettVersion, selection, controller.signal, fromDetail)
      .then((value) => {
        if (!cancelled) setData(value);
      })
      .catch(() => {
        if (!cancelled) setData('error');
      })
      .finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [selection, attempt, fromDetail]);
  // Prime the first visible stops, then just the neighbours of the selected
  // platform on the compact renderer. Do not predict live vehicle positions.
  const primeStart = chosen === null && open === 'stops';
  useEffect(() => {
    if (!fromDetail || !route || vehicle) return;
    const map = engine.current;
    if (primeStart) return map?.primeStops?.(route.stops.slice(0, 3).map(s => s.point));
    if (chosen === null || !map?.movingPins) return;
    const adjacent = [route.stops[chosen + 1], route.stops[chosen - 1]].filter(Boolean);
    return map.primeStops?.(adjacent.map(s => s.point));
  }, [route, fromDetail, primeStart, chosen, vehicle, engine]);
  // Tapping a marker or opening the list does not change the GPS sample.
  const fleet = useMemo(() => route ? routeFleet(route, feed.rows, feed.now) : null, [route, feed.rows, feed.now]);
  const vehicles = fleet?.vehicles ?? [];
  const current = vehicles.find((v) => v.id === vehicle);
  const lng = current?.point[0], lat = current?.point[1];
  useEffect(() => {
    if (lng !== undefined && lat !== undefined) engine.current?.trackVehicle?.([lng, lat]);
  }, [engine, lng, lat]);
  const index = chosen ?? route?.anchor ?? 0;
  const selected = route?.stops[index];
  // Pins fits the line when the engine mounts. Only then restore the
  // camera once, using fresh coordinates if the rider was following a bus.
  useEffect(() => {
    if (!restore.current || !selected || !engine.current) return;
    if (vehicle && (loadingSession || feed.status === 'loading')) return;
    restore.current = false;
    const point = current?.point ?? (chosen !== null ? selected.point : null);
    if (point) engine.current.focus(point, 16.7, true);
  }, [engine, selected, chosen, vehicle, current, loadingSession, feed.status]);
  useLayoutEffect(() => {
    if (open === 'stops' && list.current) {
      const row = list.current.children[index] as HTMLElement | undefined;
      if (row)
        list.current.scrollTop = row.offsetTop - list.current.clientHeight / 2 + row.offsetHeight / 2;
    }
  }, [open, index, route]);
  // A long line can otherwise create one 7,000+ pixel scrolling texture.
  // Retain native scrolling, full row measurements and keyboard navigation.
  useLayoutEffect(() => {
    const box = open === 'stops' ? list.current : open === 'vehicles' ? busList.current : null;
    if (!box || !box.closest('[data-line-scene="compact"]')) return;
    const rows = Array.from(box.children) as HTMLElement[];
    if (rows.length < 9) {
      for (const row of rows) row.removeAttribute('data-offscreen');
      return;
    }
    const offsets = new Int32Array(rows.length + 1);
    function update() {
      if (!box) return;
      const pad = Math.max(90, box.clientHeight * 0.66);
      const start = box.scrollTop - pad, end = box.scrollTop + box.clientHeight + pad;
      for (let i = 0; i < rows.length; i++) {
        const off = offsets[i + 1] < start || offsets[i] > end;
        if (rows[i].hasAttribute('data-offscreen') !== off)
          rows[i].toggleAttribute('data-offscreen', off);
      }
    }
    function measure() {
      if (!box) return;
      for (let i = 0; i < rows.length; i++) offsets[i] = rows[i].offsetTop;
      offsets[rows.length] = box.scrollHeight;
      update();
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    box.addEventListener('scroll', update, { passive: true });
    return () => {
      box.removeEventListener('scroll', update);
      observer.disconnect();
      // Keep the last offscreen flags while the list is collapsed. Reopening
      // the same stop only moves the boundary rows of the visible window.
    };
  }, [open, route, index, fleet]);
  const focus = useCallback((point: Point) => {
    restore.current = false;
    setOpen(null);
    focusLinePoint(engine, point);
  }, [engine]);
  const choose = useCallback((i: number) => {
    if (!route) return;
    pick({ stop: i, vehicle: null });
    focus(route.stops[i].point);
  }, [route, pick, focus]);
  const inspect = useCallback((v: Vehicle) => {
    pick({ stop: chosen, vehicle: v.id });
    focus(v.point);
  }, [chosen, pick, focus]);
  // Reuse the stop rows between taps. A long line can otherwise rebuild
  // hundreds of DOM nodes every time the rider reopens the stop list.
  const marked = chosen !== null || !fromDetail ? index : -1;
  const stopRows = useMemo(() => route?.stops.map((_, i) => (
    <StopRow key={i} route={route} i={i} active={i === marked} choose={choose} />
  )), [route, marked, choose]);
  const failure = feed.status === 'stale' || feed.status === 'offline';
  const caption = loadingSession
    ? 'Oturum kontrol ediliyor…'
    : feed.status === 'ok'
      ? vehicles.length
        ? vehicles.length + ' canlı araç'
        : fleet?.stale && !fleet.outside
          ? 'Güncel araç konumu yok'
          : 'Bu yönde canlı araç görünmüyor'
      : emptyMessages[feed.status];
  const time = feed.updated && feed.status === 'ok' ? clock(feed.updated).slice(0, 5) : null;
  return (
    <>
      {route && (
        <Pins
          route={route}
          engine={engine}
          vehicles={vehicles}
          active={index}
          focusedBus={vehicles.findIndex(v => v.id === vehicle)}
          choose={choose}
          inspect={inspect}
        />
      )}
      <section
        className="hu22-itinerary hu22-surface"
        aria-label="Seçilen hat"
        data-line={selection.lineCode}
        data-route={route?.roadId ?? ''}
      >
        <div className="hu22-route-title">
          <button ref={title} onClick={back} aria-label={fromDetail ? 'Hat detayına dön' : label(selection.name) + ' durağına dön'}>
            <ArrowLeft size={20} />
          </button>
          <b>{selection.lineCode}</b>
          <h2>{label(selection.direction)} yönü</h2>
          <button onClick={close} aria-label="Hattı kapat">
            <X size={18} />
          </button>
        </div>
        {!data ? (
          <p role="status">Güzergâh yükleniyor…</p>
        ) : !route ? (
          <div className="hu22-route-error" role="alert">
            Hat bilgisi alınamadı.
            <button
              onClick={() => {
                setData(null);
                refresh((n) => n + 1);
              }}
            >
              <RotateCw size={16} />
              Tekrar dene
            </button>
            <a href={selection.href}>Hat sayfası</a>
          </div>
        ) : (
          <>
            {!loadingSession && feed.status === 'auth' && onLogin ? (
              <LiveMapLogin onLogin={onLogin} />
            ) : (
              <div className="hu22-tracking" data-active={!!vehicles.length} aria-live="polite">
                <Radio size={16} />
                {failure ? (
                  <button onClick={() => retryLive((n) => n + 1)}>
                    {caption} <RotateCw size={14} />
                  </button>
                ) : vehicles.length ? (
                  <button
                    aria-expanded={open === 'vehicles'}
                    onClick={() => setOpen(open === 'vehicles' ? null : 'vehicles')}
                  >
                    {caption} <ChevronDown size={15} />
                  </button>
                ) : (
                  <span>{caption}</span>
                )}
                {time && <time>İETT · {time}</time>}
              </div>
            )}
            {!route.roadId && <small>Yaklaşık güzergâh · Duraklar arası bağlantı</small>}
            {current ? (
              <button className="hu22-chosen" onClick={() => inspect(current)}>
                <BusFront size={16} />
                Araç {current.id} · GPS {clock(current.time)}
                <LocateFixed size={16} />
              </button>
            ) : (
              selected && (
                <button className="hu22-chosen" onClick={() => choose(index)}>
                  <MapPin size={16} />
                  {index + 1}. {label(selected.name)} {selected.code && <small>· {selected.code}</small>}
                  <LocateFixed size={16} />
                </button>
              )
            )}
            {chosen !== null && !current && selected?.code && enabled && !loadingSession && feed.status !== 'auth' && (
              <StopEstimates
                key={selected.code}
                engine={engine}
                code={selected.code}
                line={route}
                retry={retry}
                onLogin={onLogin}
              />
            )}
            <div className="hu22-route-actions">
              <button
                onClick={() => setOpen(open === 'stops' ? null : 'stops')}
                aria-expanded={open === 'stops'}
              >
                <List size={17} />
                {route.stops.length} durak{' '}
                {open === 'stops' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              <button
                onClick={() => {
                  setOpen(null);
                  restore.current = false;
                  pick(null);
                  engine.current?.overview?.(route.path);
                }}
              >
                <Maximize size={16} /> Tüm hat
              </button>
              <a href={selection.href}>Saatler</a>
            </div>
            {(fromDetail || open === 'stops') && (
              <div hidden={open !== 'stops'} className={open === 'stops' ? 'hu22-runlist' : undefined}
                ref={list} role="region" aria-label="Sıralı duraklar">
                {stopRows}
              </div>
            )}
            {(fromDetail || open === 'vehicles') && vehicles.length > 0 && (
              <div ref={busList} hidden={open !== 'vehicles'} className={open === 'vehicles' ? 'hu22-runlist' : undefined}
                role="region" aria-label="Canlı araçlar">
                {vehicles.map((v) => (
                  <button key={v.id} onClick={() => inspect(v)}>
                    <BusFront size={18} />
                    <span>
                      {v.id}
                      <small>
                        {label(route.stops.find((s) => s.code && s.code === v.stopCode)?.name ?? '')}
                      </small>
                    </span>
                    <time>{clock(v.time)}</time>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
