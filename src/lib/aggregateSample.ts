import { getAnalyticsPublicPath } from '../app/api/analytics/page-view/path.ts';

const families = {
  '': 'home',
  'yol-tarifi': 'directions',
  'otobus-duraklari': 'stops',
  'otobus-hatlari': 'lines',
  'minibus-hatlari': 'lines',
  'rayli-sistemler': 'lines',
  'saat-bilgileri': 'schedules',
  'ulasim-rehberi': 'guides',
  harita: 'maps',
  'yuruyus-rotalari': 'walks',
} as const;
type Group = typeof families[keyof typeof families] | 'other' | 'directories';
const groups = new Set<string>([...Object.values(families), 'other', 'directories']);
const countLimit = 20;
const maxSeconds = 1800;
const idleAfterMs = 30_000;
const roundedSeconds = (ms: number) => ms > 0 ? Math.max(1, Math.round(ms / 1000)) : 0;
type Device = 'mobile' | 'desktop';
type Stop = 'none' | 'pending' | 'ready' | 'empty' | 'error';
const isGuide = (group: unknown) => group === 'guides' || group === 'walks';

export function aggregateDevice(width: number): Device {
  return width < 768 ? 'mobile' : 'desktop';
}

export function aggregateGroup(pathname: string | null, minibusDistrict = false): Group | null {
  // These public indexes are aggregate-only. Do not expand the list of stored URL paths.
  if (pathname && pathname.length <= 240 && /^\/yuruyus-rotalari(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,2}\/?$/u.test(pathname)) return 'walks';
  if (pathname && /^\/otobus-duraklari(?:\/harf\/(?:[a-z]|0-9))?\/?$/u.test(pathname)) return 'directories';
  const path = getAnalyticsPublicPath(pathname);
  if (path === null) return null;
  const [, family, section, line] = path.split('/');
  if (family === 'minibus-hatlari' && (!line || minibusDistrict)) return 'directories';
  if (family === 'rayli-sistemler' && !section) return 'directories';
  if (family === 'otobus-hatlari' && (!section || (!line && /^(?:adana|ankara|eskisehir|gaziantep|istanbul|izmir|konya)$/u.test(section)))) {
    return 'directories';
  }
  return Object.hasOwn(families, family) ? families[family as keyof typeof families] : 'other';
}

export function createAggregateSample(group: Group, start: number, device: Device, resumed: boolean) {
  let last = start;
  let activeMs = 0;
  let idleMs = 0;
  let clicks = 0;
  let routes = 0;
  let depth = 0;
  let results = 0;
  let awaitingResult = false;
  let schedule = 0;
  let guideRoute = 0;
  let guideMap = 0;
  let guideSection = 0;
  let stop: Stop = 'none';
  let wait = 0;
  let engaged = 0;
  let finished = false;

  // Each interval starts at page entry or an explicit interaction. Keep only totals.
  function advance(now: number) {
    if (!Number.isFinite(now) || now <= last) return;
    const elapsed = Math.min(now - last, maxSeconds * 1000 - activeMs - idleMs);
    const active = Math.min(elapsed, idleAfterMs);
    activeMs += active;
    idleMs += elapsed - active;
    last = now;
  }

  function interact(now: number) {
    if (finished) return;
    advance(now);
    engaged = 1;
  }

  function click(now: number) {
    if (finished) return;
    interact(now);
    clicks = Math.min(countLimit, clicks + 1);
  }

  function route(now: number) {
    if (finished) return;
    interact(now);
    awaitingResult = routes < countLimit;
    routes = Math.min(countLimit, routes + 1);
  }

  function action(kind: unknown, now: number) {
    if (finished) return;
    if (kind === 'route_search') route(now);
    if (kind === 'route_result' && awaitingResult) {
      results++;
      awaitingResult = false;
    }
    if (kind === 'schedule') schedule = 1;
    if (isGuide(group) && kind === 'guide_route') guideRoute = 1;
    if (isGuide(group) && kind === 'guide_map') guideMap = 1;
    if (isGuide(group) && kind === 'guide_section') {
      interact(now);
      guideSection = 1;
    }
  }

  // Measure until the first answer, including a terminal empty/error state.
  // A widget already resolved at the start of this period has no observed wait.
  function stopState(state: unknown, now: number) {
    if (group !== 'stops' || finished || (stop !== 'none' && stop !== 'pending')) return;
    if (state === 'loading') stop = 'pending';
    else if (state === 'ready' || state === 'empty' || state === 'error') {
      if (stop === 'pending') wait = Math.min(maxSeconds, roundedSeconds(now - start));
      stop = state;
    }
  }

  function scroll(percent: number, now: number) {
    if (finished || !Number.isFinite(percent)) return;
    interact(now);
    depth = Math.max(depth, Math.min(100, Math.floor(percent / 5) * 5));
  }

  function finish(now: number) {
    if (finished) return null;
    finished = true;
    advance(now);
    const active = roundedSeconds(activeMs);
    const idle = Math.min(maxSeconds - active, roundedSeconds(idleMs));
    if (stop === 'pending') wait = active + idle;
    return {
      group, device, resumed: Number(resumed), clicks, routes, results, depth, active, idle, engaged,
      ...(isGuide(group) ? { guideSection } : {}),
      schedule, guideRoute, guideMap, stop, wait: Math.min(wait, active + idle),
    };
  }

  return { interact, click, route, action, stopState, scroll, finish };
}

type Sample = NonNullable<ReturnType<ReturnType<typeof createAggregateSample>['finish']>>;
const legacyFields = ['group', 'clicks', 'routes', 'depth', 'active', 'idle', 'engaged'];
const fields = [...legacyFields, 'device', 'resumed', 'results', 'schedule', 'guideRoute', 'guideMap', 'stop', 'wait'];
type LegacySample = Pick<Sample, 'group' | 'clicks' | 'routes' | 'depth' | 'active' | 'idle' | 'engaged'>;
const bounded = (value: unknown, max: number, step = 1): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max && value % step === 0;

export function isAggregateSample(value: unknown): value is Sample | LegacySample {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const legacy = keys.length === legacyFields.length;
  const expected = legacy ? legacyFields : fields;
  const hasSection = !legacy && Object.hasOwn(value, 'guideSection');
  if (keys.length !== expected.length + Number(hasSection) || !expected.every(field => Object.hasOwn(value, field))) return false;
  const { group, clicks, routes, depth, active, idle, engaged, device, resumed, results, schedule, guideRoute, guideMap, guideSection, stop, wait }
    = value as Record<string, unknown>;
  if (typeof group !== 'string' || !groups.has(group)
    || !bounded(clicks, countLimit) || !bounded(routes, countLimit) || !bounded(depth, 100, legacy ? 25 : 5)
    || !bounded(active, maxSeconds, legacy ? 5 : 1) || !bounded(idle, maxSeconds, legacy ? 5 : 1)
    || active + idle > maxSeconds || !(engaged === 1 || (engaged === 0 && clicks === 0 && routes === 0 && depth === 0))) return false;
  if (legacy) return group !== 'walks' && group !== 'directories';
  return (device === 'mobile' || device === 'desktop') && bounded(resumed, 1)
    && bounded(results, routes) && bounded(schedule, 1) && bounded(guideRoute, 1) && bounded(guideMap, 1)
    && (!hasSection || (isGuide(group) && bounded(guideSection, 1) && (!guideSection || engaged === 1)))
    && (!(guideRoute || guideMap) || (isGuide(group) && engaged === 1))
    && bounded(wait, active + idle)
    && ((stop === 'none' && wait === 0) || (group === 'stops'
      && ((stop === 'pending' && wait === active + idle) || stop === 'ready' || stop === 'empty' || stop === 'error')));
}
