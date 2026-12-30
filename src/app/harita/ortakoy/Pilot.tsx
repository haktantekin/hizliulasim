'use client';

import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import {
  ArrowDownUp,
  ArrowLeft,
  Box,
  BusFront,
  ChevronRight,
  ChevronDown,
  Crosshair,
  Footprints,
  Info,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Maximize,
  Minus,
  Navigation,
  Plus,
  Radio,
  X,
} from 'lucide-react';
import LogoIcon from '@/components/icons/LogoIcon';
import {
  clock,
  directions,
  fromStop,
  guide,
  mosque,
  paths,
  routes,
  shortName,
  title,
  walkId,
} from './data';
import MapFilters from './MapFilters';
import { initialFilters, type Filters } from './layers';
import type { MapRow } from './groves';
import CitySymbols from './CitySymbols';
import type { CityPlace } from './places';
import type { Direction, Engine, Point, Walk } from './engine-types';
import { useLine } from './use-line';
import { districts } from './istanbul';
import 'maplibre-gl/dist/maplibre-gl.css';
import 'leaflet/dist/leaflet.css';
import './pilot.css';

import type { Selection as RouteSelection } from './service-route';
const ServiceMap = lazy(() => import('./ServiceMap'));
const StopBoard = lazy(() => import('./StopBoard'));

type Props = {
  liveStops?: boolean;
  initialRoute?: { stop: CityPlace; service: RouteSelection };
  enabled: boolean;
  city?: boolean;
  loadingSession?: boolean;
  onLogin?: () => void;
  retry?: number;
  endpoint?: string;
  linkBase?: string;
};
type Selection =
  { type: 'line' | 'guide' | 'stops' | 'walking' | 'fleet' } | { type: 'stop' | 'bus'; id: string };
const lineView: Selection = { type: 'line' };
const anchor = (p: Point) => ({ 'data-lng': p[0], 'data-lat': p[1] });
const modeText = {
  offline: 'İETT’ye ulaşılamadı',
  stale: 'Güncel konum alınamadı',
  loading: 'İETT’ye bağlanılıyor…',
  auth: 'Canlı araçlar için giriş yap',
  ok: '',
};

function BusIcon() {
  return (
    <svg width="48" height="34" viewBox="0 0 48 34" aria-hidden>
      <ellipse cx="24" cy="29" rx="21" ry="3" fill="#17284a" opacity=".2" />
      <g stroke="#172f51" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M3 10Q3 6 7 6L33 4L42 6L45 11V26L39 29H6Q3 29 3 25Z" fill="#ff9516" />
        <path d="M4 10H36V21H4M36 10L44 11V20L36 21Z" fill="#294b6a" />
        <path d="M4 9L8 5L33 4L42 6L36 10Z" fill="#ffdf84" />
        <path d="M11 11V20M19 11V20M27 11V20M36 10V27" stroke="#ffb441" />
        <path d="M4 23H35M39 24H43" stroke="#fff5d1" />
        <circle cx="11" cy="28" r="3.5" fill="#fff" />
        <circle cx="30" cy="28" r="3.5" fill="#fff" />
      </g>
    </svg>
  );
}

export default function Pilot({
  enabled,
  city = false,
  liveStops = enabled,
  initialRoute,
  loadingSession,
  onLogin,
  retry = 0,
  endpoint = '/api/iett/konum?hatKodu=22',
  linkBase = '',
}: Props) {
  const container = useRef<HTMLDivElement>(null),
    points = useRef<HTMLDivElement>(null),
    engine = useRef<Engine | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [ready, setReady] = useState<'waiting' | 'gl' | 'flat' | 'error'>('waiting');
  const [tilted, setTilted] = useState(true);
  const [trip, setTrip] = useState<RouteSelection | null>(initialRoute?.service ?? null);
  const inService = !!trip && city && ready === 'gl';
  function board(code: string, name: string) {
    return (
      <Suspense fallback={<small role="status">Durak bilgileri alınıyor…</small>}>
        <StopBoard
          key={[code, liveStops, loadingSession, retry].join(':')}
          code={code}
          name={name}
          onRoute={ready === 'gl' ? setTrip : undefined}
          enabled={liveStops}
          loadingSession={loadingSession}
          linkBase={linkBase}
          onLogin={onLogin}
          retry={retry}
        />
      </Suspense>
    );
  }
  const [place, setPlace] = useState<CityPlace | null>(initialRoute?.stop ?? null);
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [duty, setDuty] = useState<MapRow[] | null | undefined>(undefined);
  const showDuty = filters.visible.includes('pharmacies');
  useEffect(() => {
    if (!showDuty) return;
    const controller = new AbortController();
    let pending = false;
    async function load() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const { fetchDutyPharmacies } = await import('../../../lib/transit/duty-pharmacies-client');
        const data = await fetchDutyPharmacies({ signal: controller.signal });
        const rows: MapRow[] = [];
        for (const p of data.pharmacies) {
          if (
            p.province !== 'İstanbul' ||
            !p.longitude ||
            !p.latitude ||
            p.dutyStatus !== 'active' ||
            !p.startsAt ||
            !p.endsAt ||
            p.startsAt * 1000 > Date.now() ||
            p.endsAt * 1000 <= Date.now()
          )
            continue;
          rows.push([Math.round(p.longitude * 1e5), Math.round(p.latitude * 1e5), 'pharmacies', p.name]);
        }
        if (!controller.signal.aborted) setDuty(rows);
      } catch {
        if (!controller.signal.aborted) setDuty(null);
      } finally {
        pending = false;
      }
    }
    void load();
    const timer = setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [showDuty]);
  useEffect(() => {
    if (ready === 'gl' && city) engine.current?.layers?.(filters, showDuty ? (duty ?? []) : []);
  }, [city, ready, filters, duty, showDuty]);
  const [near, setNear] = useState(true);
  const [area, setArea] = useState('Ortaköy');
  const onArea = useCallback((isNear: boolean) => {
    setNear(isNear);

    if (isNear) setArea('Ortaköy');
    else setArea((a) => (a === 'Ortaköy' ? 'İstanbul' : a));
  }, []);
  const [direction, setDirection] = useState<Direction>('G');
  const [selected, select] = useState<Selection>(lineView);
  const [follow, setFollow] = useState<string | null>(null);
  const walk: Walk | null = selected.type === 'walking' ? walkId(direction) : null;
  const { status, vehicles, now, stale, outside } = useLine(enabled && near && !inService, endpoint, retry);
  const stops = routes[direction].stops,
    origin = stops.find((s) => s.code === walkId(direction))!;
  const stop = selected.type === 'stop' ? stops.find((s) => s.code === selected.id) : null;
  const vehicle = selected.type === 'bus' ? vehicles.find((v) => v.id === selected.id) : null;
  const following = vehicles.find((v) => v.id === follow);
  const [fx, fy] = following?.point ?? [];
  const lineStatus =
    !enabled && !onLogin && !loadingSession
      ? 'Yerel test · Canlı araçlar kapalı'
      : loadingSession
        ? 'Oturum kontrol ediliyor…'
        : status !== 'ok'
          ? modeText[status]
          : vehicles.length
            ? vehicles.length + ' araç Ortaköy’de'
            : stale > 0 && !outside
              ? 'Güncel konum yok'
              : 'Bölgede güncel araç yok';
  const position = useCallback(() => {
    const map = engine.current;
    if (!points.current || !map || points.current.hidden) return;
    const w = points.current.clientWidth;
    const pins: { el: HTMLElement; x: number; y: number }[] = [];
    const labels: { el: HTMLElement; x: number; y: number; width: number }[] = [];
    const obstacles: { x: number; y: number }[] = [];
    for (const el of points.current.querySelectorAll<HTMLElement>('[data-lng]')) {
      const pos = map.project([Number(el.dataset.lng), Number(el.dataset.lat)]);
      const x = Math.round(pos.x),
        y = Math.round(pos.y);
      pins.push({ el, x, y });
      const label = el.querySelector<HTMLElement>('.hu22-name,.hu22-pin-guide b');
      if (label) labels.push({ el: label, x, y, width: label.offsetWidth });
    }
    // Measure all labels before writing any transforms. Interleaving the
    // two forces a style recalculation per stop while dragging the map.
    for (const { el, x, y } of pins) {
      el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
      if (el.classList.contains('hu22-pin-bus')) obstacles.push({ x, y: y - 20 });
      if (el.firstElementChild?.classList.contains('hu22-district'))
        el.style.visibility = x < 72 || x > w - 72 ? 'hidden' : 'visible';
    }
    for (const { el, x, y, width } of labels) {
      const limit = (dx: number) => Math.max(width / 2 + 8 - x, Math.min(dx, w - width / 2 - 8 - x));
      const distance = el.tagName === 'B' ? 58 : 32;
      const below = distance,
        above = -distance;
      const options = [
        [0, below],
        [0, above],
        [width / 2 + 30, below],
        [-width / 2 - 30, below],
        [width / 2 + 30, above],
        [-width / 2 - 30, above],
        [0, below + 33],
      ];
      const [dx, dy] =
        options.find(
          ([shift, height]) =>
            y + height > 85 &&
            !obstacles.some(
              (q) => Math.abs(q.x - x - limit(shift)) < width / 2 + 26 && Math.abs(q.y - y - height) < 45,
            ),
        ) || options[0];
      el.style.translate = limit(dx) + 'px ' + (dy - distance) + 'px';
      el.style.visibility = x < 0 || x > w || y < 58 ? 'hidden' : '';
      obstacles.push({ x: x + limit(dx), y: y + dy });
    }
  }, []);
  useEffect(() => {
    const root = container.current!;
    let dead = false,
      switched = false;
    const clearFollow = () => {
      setFollow(null);
      setPlace(null);
      if (city) setArea((a) => (a === 'Ortaköy' ? a : ''));
    };
    const fallback = async () => {
      if (dead || switched) return;
      switched = true;
      try {
        const mod = await import('./fallback');
        if (dead) return;
        engine.current?.destroy();
        root.replaceChildren();
        engine.current = mod.createFallback(root, position, clearFollow);
        setTilted(false);
        onArea(true);
        setReady('flat');
        position();
      } catch {
        if (!dead) setReady('error');
      }
    };
    async function start() {
      try {
        if (!window.WebGL2RenderingContext) {
          void fallback();
          return;
        }
        const mod = await import('./map');
        const style = city
          ? (await import('./city-style')).cityStyle()
          : (await import('./local-style')).plan();
        if (dead || switched) return;
        engine.current = mod.createEngine(
          root,
          position,
          clearFollow,
          () => {
            if (!dead && !switched) setReady('gl');
          },
          fallback,
          setTilted,
          style,
          city,
          onArea,
          (value) => {
            if (dead || switched) return;
            setPlace(value);
            engine.current?.focus(value.point, 17.55, !!value.stopCode);
          },
        );
      } catch {
        void fallback();
      }
    }
    void start();
    return () => {
      dead = true;
      engine.current?.destroy();
      engine.current = null;
    };
  }, [position, city, onArea]);
  useLayoutEffect(() => {
    position();
  });
  useEffect(() => engine.current?.show(direction, walk), [direction, walk, ready]);
  useEffect(() => {
    if (follow && fx !== undefined && fy !== undefined) engine.current?.focus([fx, fy], 17.25);
  }, [follow, fx, fy]);
  function returnToStop() {
    const platform = place?.stopCode ? place : stop;
    setTrip(null);
    if (platform) engine.current?.focus(platform.point, 17.55, true);
  }
  function setPanel(value: Selection) {
    setTrip(null);
    setPlace(null);
    setFollow(null);
    select(value);
  }
  function reset() {
    setPanel(lineView);
    engine.current?.reset();
  }
  function visit(name: string) {
    setPanel(lineView);
    setArea(name);
    if (name === 'Ortaköy') {
      reset();
      return;
    }
    if (name === 'İstanbul') engine.current?.visit?.([28.982, 41.044], 10.3);
    else engine.current?.visit?.(districts[name as keyof typeof districts], 16.45);
  }
  function change() {
    const d = direction === 'G' ? 'D' : 'G';
    setDirection(d);
    setPanel(selected.type === 'stops' || selected.type === 'guide' ? selected : lineView);
    if (selected.type === 'bus' || selected.type === 'stop' || selected.type === 'walking')
      engine.current?.reset();
  }
  function openStop(code: string) {
    const s = stops.find((t) => t.code === code);
    if (!s) return;
    setPanel({ type: 'stop', id: code });
    engine.current?.focus(s.point, 17.25, city);
  }
  function openBus(id: string) {
    const b = vehicles.find((t) => t.id === id);
    if (!b) return;
    if (b.direction) setDirection(b.direction);
    setPanel({ type: 'bus', id });
    engine.current?.focus(b.point, 17.25);
  }
  function openGuide() {
    setPanel({ type: 'guide' });
    engine.current?.focus(mosque.point, 17.05);
  }
  function walkHere() {
    setPanel({ type: 'walking' });
    engine.current?.show(direction, walkId(direction));
    engine.current?.fit([origin.point, ...paths[walkId(direction)].path, mosque.point]);
  }
  return (
    <main
      className="hu22"
      data-transit-map-screen=""
      aria-label={city ? 'İstanbul harita pilotu' : '22 hattı Ortaköy harita pilotu'}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !dialog.current?.open && !(e.target as HTMLElement).closest('dialog')) {
          if (inService) returnToStop();
          else setPanel(lineView);
        }
      }}
    >
      <div
        className="hu22-map"
        data-active-stop={place?.stopCode}
        ref={container}
        aria-label={city ? 'İstanbul haritası' : 'Ortaköy haritası'}
      />
      {city && (
        <CitySymbols />
      )}
      {ready === 'waiting' && (
        <span className="hu22-load" role="status">
          {city ? 'İstanbul' : 'Ortaköy'} haritası hazırlanıyor…
        </span>
      )}
      {ready === 'error' && (
        <span className="hu22-load" role="alert">
          Harita açılamadı. Durakları ve yol tarifini aşağıdan seçebilirsin.
        </span>
      )}
      <div
        className="hu22-points"
        ref={points}
        hidden={inService || !near || ready === 'waiting' || ready === 'error'}
      >
        {filters.visible.includes('districts') && selected.type !== 'walking' && (
          <>
            <div {...anchor([29.02537, 41.05046])}>
              <b className="hu22-district">ORTAKÖY</b>
            </div>
            <div {...anchor([29.0294, 41.04618])}>
              <span className="hu22-sea">İstanbul Boğazı</span>
            </div>
          </>
        )}
        {filters.visible.includes('bus') &&
          stops.map((s) => (
            <div
              key={s.code}
              {...anchor(s.point)}
              className={'hu22-pin-stop' + (stop?.code === s.code ? ' chosen' : '')}
            >
              <button aria-label={s.name + ' durağı ' + s.code} onClick={() => openStop(s.code)}>
                <span className="hu22-dot" />
                <span className="hu22-name">{shortName(s.name)}</span>
              </button>
            </div>
          ))}
        <div
          hidden={!filters.visible.includes('guides')}
          className="hu22-pin-guide"
          {...anchor(mosque.point)}
        >
          <button onClick={openGuide} aria-label="Ortaköy Camii nasıl gidilir">
            <span>
              <MapPin size={18} strokeWidth={2.5} />
            </span>
            <b>Ortaköy Camii</b>
          </button>
        </div>
        {vehicles.map((b) => (
          <div key={b.id} className="hu22-pin-bus" {...anchor(b.point)}>
            <button onClick={() => openBus(b.id)} aria-label={'22 · Araç ' + b.id + ' · ' + clock(b.time)}>
              <span>
                <i />
                22
              </span>
              <BusIcon />
            </button>
          </div>
        ))}
      </div>
      <header className="hu22-brand hu22-surface">
        <a href={linkBase + '/'} aria-label="Hızlı Ulaşım ana sayfa">
          <LogoIcon size={32} color="#ff680b" />
        </a>
        <div>
          <strong>Hızlı Ulaşım</strong>
          {city && ready === 'gl' ? (
            <label className="hu22-area">
              <select aria-label="Haritada bölge seç" value={area} onChange={(e) => visit(e.target.value)}>
                <option value="" disabled>
                  İlçe seç
                </option>
                <option>Ortaköy</option>
                <option value="İstanbul">İstanbul geneli</option>
                <optgroup label="İlçeler">
                  {Object.keys(districts).map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </optgroup>
              </select>
              <ChevronDown size={14} aria-hidden />
            </label>
          ) : (
            <small>Ortaköy · İstanbul</small>
          )}
        </div>
        <button aria-label="Harita bilgisi" onClick={() => dialog.current?.showModal()}>
          <Info size={19} />
        </button>
      </header>
      {ready === 'gl' ? (
        <div role="group" aria-label="Harita görünümü" className="hu22-view hu22-surface">
          <button aria-pressed={!tilted} onClick={() => engine.current?.tilt(false)}>
            <MapIcon size={17} />
            2B
          </button>
          <button aria-pressed={tilted} onClick={() => engine.current?.tilt(true)}>
            <Box size={17} />
            3B
          </button>
        </div>
      ) : (
        ready === 'flat' && <span className="hu22-view hu22-surface">2B harita</span>
      )}
      {city && !inService && ready === 'gl' && (
        <>
          <MapFilters
            value={filters}
            change={(next) => {
              if (!next.visible.includes('pharmacies')) setDuty(undefined);
              setFilters(next);
              setPanel(lineView);
            }}
          />
          {showDuty && !duty?.length && (
            <small role="status" className="hu22-layer-status hu22-surface">
              {duty === undefined
                ? 'Nöbetler yükleniyor…'
                : duty === null
                  ? 'Nöbet bilgisi alınamadı.'
                  : 'Etkin nöbet kaydı yok.'}
            </small>
          )}
        </>
      )}
      <div className="hu22-tools">
        <button aria-label="Ortaköy’e dön" title="Ortaköy’e dön" onClick={reset}>
          <Crosshair size={21} />
        </button>
        {ready === 'gl' && (
          <button
            aria-label="Haritayı döndür"
            title="Haritayı döndür"
            onClick={() => engine.current?.rotate()}
          >
            <Navigation size={21} color="#ff6413" fill="#ffb24e" />
          </button>
        )}
        <button aria-label="Yaklaş" onClick={() => engine.current?.zoom(0.8)}>
          <Plus size={22} />
        </button>
        <button aria-label="Uzaklaş" onClick={() => engine.current?.zoom(-0.8)}>
          <Minus size={22} />
        </button>
      </div>
      <section
        hidden={inService || !near || !!place}
        className="hu22-panel hu22-surface"
        aria-label="Hat ve yol tarifi"
      >
        {selected.type === 'line' ? (
          <>
            <div className="hu22-row">
              <span className="hu22-badge">
                <BusFront size={23} />
                22
              </span>
              <div className="hu22-head">
                <h1>{title[direction]} yönü</h1>
                <small>{routes[direction].direction}</small>
              </div>
              <button
                className="hu22-square"
                onClick={change}
                title="Yönü değiştir"
                aria-label="Yönü değiştir"
              >
                <ArrowDownUp size={19} />
              </button>
              <button
                className="hu22-square"
                title="Güzergâhın tamamını göster"
                aria-label="Dört durağı göster"
                onClick={() => engine.current?.fit(routes[direction].path)}
              >
                <Maximize size={18} />
              </button>
            </div>
            <button
              className="hu22-status"
              data-live={vehicles.length > 0}
              onClick={() => {
                if (status === 'auth') onLogin?.();
                else {
                  setPanel({ type: 'fleet' });
                  engine.current?.fit(routes[direction].path);
                }
              }}
              disabled={!!loadingSession || (!enabled && !onLogin)}
            >
              <Radio size={19} />
              <strong>{lineStatus}</strong>
              {vehicles.length > 0 && <small>{clock(Math.max(...vehicles.map((v) => v.time)))}</small>}
              <ChevronRight size={17} />
            </button>
            <div className="hu22-actions">
              <button onClick={() => setPanel({ type: 'stops' })}>
                <List size={18} />
                Duraklar (4)
              </button>
              <button onClick={openGuide}>
                <MapPin size={16} />
                Nasıl Gidilir?
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="hu22-row hu22-secondary">
              <button aria-label="Hat bilgisine dön" className="hu22-square" onClick={reset}>
                <ArrowLeft size={19} />
              </button>
              <h2>
                {selected.type === 'guide'
                  ? 'Ortaköy Camii'
                  : selected.type === 'walking'
                    ? 'Camiye yürüyüş'
                    : selected.type === 'stops'
                      ? title[direction] + ' yönü'
                      : selected.type === 'stop'
                        ? stop?.name
                        : selected.type === 'bus'
                          ? '22 · ' + selected.id
                          : '22 · Ortaköy’deki araçlar'}
              </h2>
              {selected.type === 'stops' && (
                <button className="hu22-square" onClick={change} aria-label="Yönü değiştir">
                  <ArrowDownUp size={19} />
                </button>
              )}
            </div>
            {selected.type === 'stops' && (
              <div className="hu22-list">
                {stops.map((s) => (
                  <button key={s.code} onClick={() => openStop(s.code)}>
                    <i className="hu22-dot" />
                    {shortName(s.name)}
                    <small>{s.code}</small>
                    <ChevronRight size={15} />
                  </button>
                ))}
              </div>
            )}
            {selected.type === 'stop' && stop && (
              <>
                <p>
                  Durak {stop.code} · {title[direction]} yönü
                </p>
                {city && near && !place && !inService && board(stop.code, stop.name)}
                <div className="hu22-actions">
                  <a href={linkBase + directions(stop)}>
                    <Navigation size={16} />
                    Durağa git
                  </a>
                  {stop.code === origin.code ? (
                    <button onClick={walkHere}>
                      <Footprints size={16} />
                      Camiye yürü
                    </button>
                  ) : (
                    <a href={linkBase + fromStop(stop)}>Camiye rota</a>
                  )}
                </div>
              </>
            )}
            {selected.type === 'guide' && (
              <>
                <p>
                  <a href={linkBase + guide}>Büyük Mecidiye Camii rehberi ↗</a>
                </p>
                <button className="hu22-walk" onClick={walkHere}>
                  <Footprints size={18} /> Ortaköy durağından yürü · {paths[walkId(direction)].meters} m
                  <ChevronRight size={16} />
                </button>
                <a className="hu22-primary" href={linkBase + directions(mosque)}>
                  <LocateFixed size={18} />
                  Konumumdan Yol Tarifi
                </a>
              </>
            )}
            {selected.type === 'walking' && walk && (
              <>
                <p>Ortaköy ({walk}) → Cami yakınındaki yaya alanı</p>
                <div className="hu22-row">
                  <strong>
                    <Footprints size={17} /> {paths[walk].meters} m · ~{Math.ceil(paths[walk].meters / 75)}{' '}
                    dk
                  </strong>
                  <a className="hu22-primary" href={linkBase + fromStop(origin)}>
                    Yol Tarifi <ChevronRight size={16} />
                  </a>
                </div>
              </>
            )}
            {selected.type === 'fleet' && (
              <>
                <p>{lineStatus} · Her iki yön</p>
                <div className="hu22-list">
                  {vehicles.map((b) => (
                    <button key={b.id} onClick={() => openBus(b.id)}>
                      <BusFront size={17} />
                      {b.id} · {b.direction ? title[b.direction] : 'Yön belirsiz'}
                      <small>{clock(b.time)}</small>
                      <ChevronRight size={17} />
                    </button>
                  ))}
                </div>
                <small>
                  {status === 'ok'
                    ? outside + ' araç bölge dışında. ' + (stale ? stale + ' eski kayıt gizlendi. ' : '')
                    : ''}
                  60 sn’de bir yenilenir.
                </small>
              </>
            )}
            {selected.type === 'bus' &&
              (vehicle ? (
                <>
                  <p>
                    {vehicle.direction ? title[vehicle.direction] + ' yönü' : 'Yön doğrulanmadı'} ·{' '}
                    {clock(vehicle.time)} · {Math.max(0, Math.floor((now - vehicle.time) / 1000))} sn önce
                  </p>
                  <button className="hu22-primary" onClick={() => setFollow(follow ? null : vehicle.id)}>
                    <Crosshair size={18} />
                    {follow ? 'Takibi bırak' : 'Aracı takip et'}
                  </button>
                </>
              ) : (
                <p>Bu aracın bölgede güncel konumu yok.</p>
              ))}
          </>
        )}
      </section>
      {trip && inService && (
        <Suspense
          fallback={
            <span className="hu22-load" role="status">
              Hat açılıyor…
            </span>
          }
        >
          <ServiceMap
            selection={trip}
            engine={engine}
            enabled={liveStops}
            loadingSession={loadingSession}
            retry={retry}
            onLogin={onLogin}
            back={returnToStop}
            close={() => setPanel(lineView)}
          />
        </Suspense>
      )}
      {!inService && place && (
        <section
          className="hu22-place-card hu22-surface"
          aria-label={place.stopCode ? 'Seçilen durak' : 'Seçilen yer'}
        >
          <button
            className="hu22-place-close"
            aria-label="Yer bilgisini kapat"
            onClick={() => setPlace(null)}
          >
            <X size={20} />
          </button>
          {place.platforms ? (
            <select
              className="hu22-platforms"
              aria-label="Bu konumdaki duraklar"
              value={place.stopCode}
              onChange={(event) => {
                const platform = place.platforms?.find((p) => p.code === event.target.value);
                if (platform) setPlace({ ...place, name: platform.name, stopCode: platform.code });
              }}
            >
              {place.platforms.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code} · {p.name}
                </option>
              ))}
            </select>
          ) : (
            <small>{place.stopCode ? 'İETT · Durak ' + place.stopCode : place.category}</small>
          )}
          <h2>{place.name}</h2>
          {place.stopCode && board(place.stopCode, place.name)}
          <div className="hu22-actions">
            <a className="hu22-primary" href={linkBase + directions(place)}>
              <Navigation size={17} />
              Yol Tarifi
            </a>
            {place.href && (
              <a href={linkBase + place.href}>
                Nasıl Gidilir? <ChevronRight size={16} />
              </a>
            )}
          </div>
        </section>
      )}
      {!near && !place && !inService && (
        <button className="hu22-return hu22-surface" onClick={reset}>
          <BusFront size={18} />
          22 · Ortaköy hattına dön
          <ChevronRight size={17} />
        </button>
      )}
      <div className="hu22-credits">
        {city && ready === 'gl' && <>Protomaps · </>}
        <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap
        </a>{' '}
        ·{' '}
        <a target="_blank" rel="noopener" href="https://docs.overturemaps.org/attribution/">
          Overture
        </a>{' '}
        · Microsoft · İETT
        {walk && (
          <>
            {' '}
            ·{' '}
            <a target="_blank" rel="noopener" href="https://routing.openstreetmap.de/">
              OSRM / FOSSGIS
            </a>{' '}
            ·{' '}
            <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/fixthemap">
              Haritayı düzelt
            </a>
          </>
        )}
      </div>
      <dialog className="hu22-info" ref={dialog}>
        <div className="hu22-row">
          <h2>{city ? 'İstanbul haritası' : 'Ortaköy · 22 hattı'}</h2>
          <button aria-label="Kapat" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </div>
        <p>
          {city && ready === 'gl'
            ? 'Sol üstten 39 ilçeden birini seçebilirsin. 22 hattı yalnızca Ortaköy bölümünde gösterilir. '
            : ''}
          Turuncu çizgi ve duraklar seçtiğin yönü gösterir. Küçük otobüsler her iki yöndeki son İETT
          konumlarıdır. Araçlara dokunarak verinin saatini görebilirsin.
        </p>
        <p>
          Galatasaray Üniversitesi ile Şifa Yurdu arasındaki pilot bölümde, yolun en fazla 110 metre
          yakınındaki araçlar gösterilir. Konumlar dakikada bir sorgulanır, üç dakikadan eski ölçümler
          gizlenir.
        </p>
        <p>
          Haritayı sürükleyebilir, iki parmakla yakınlaştırabilir ve döndürebilirsin. Binaların
          yükseklikleri, ağaçlar, köprü ve vapurlar temsili çizilmiştir.{' '}
          {ready === 'flat'
            ? 'Yalnızca Ortaköy’ün 2B haritası kullanılabiliyor.'
            : '3B görünüm MapLibre ve Three.js ile çalışır.'}
        </p>
        <p>
          Yürüyüş rotası, durağa yakın yaya yolundan caminin yaklaşık 31 metre yakınına gider. Dakika hesabı
          ortalama yürüme hızına dayanır.
        </p>
        <small>
          İETT · © OpenStreetMap contributors · Overture Maps Foundation · Microsoft Global ML Building
          Footprints · ODbL 1.0 · OSRM / FOSSGIS
        </small>
      </dialog>
    </main>
  );
}
