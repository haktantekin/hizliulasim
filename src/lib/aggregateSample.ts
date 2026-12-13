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
} as const;
type Group = typeof families[keyof typeof families] | 'other';
const groups = new Set<string>([...Object.values(families), 'other']);
const countLimit = 20;
const maxSeconds = 1800;
const idleAfterMs = 30_000;
const roundedSeconds = (ms: number) => Math.round(ms / 5000) * 5;

export function aggregateGroup(pathname: string | null): Group | null {
  const path = getAnalyticsPublicPath(pathname);
  if (path === null) return null;
  const family = path.split('/')[1];
  return Object.hasOwn(families, family) ? families[family as keyof typeof families] : 'other';
}

export function createAggregateSample(group: Group, start: number) {
  let last = start;
  let activeMs = 0;
  let idleMs = 0;
  let clicks = 0;
  let routes = 0;
  let depth = 0;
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
    routes = Math.min(countLimit, routes + 1);
  }

  function scroll(percent: number, now: number) {
    if (finished || !Number.isFinite(percent)) return;
    interact(now);
    depth = Math.max(depth, Math.min(100, Math.floor(percent / 25) * 25));
  }

  function finish(now: number) {
    if (finished) return null;
    finished = true;
    advance(now);
    const active = roundedSeconds(activeMs);
    const idle = Math.min(maxSeconds - active, roundedSeconds(idleMs));
    return { group, clicks, routes, depth, active, idle, engaged };
  }

  return { interact, click, route, scroll, finish };
}

type Sample = NonNullable<ReturnType<ReturnType<typeof createAggregateSample>['finish']>>;
const fields = ['group', 'clicks', 'routes', 'depth', 'active', 'idle', 'engaged'];
const bounded = (value: unknown, max: number, step = 1): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max && value % step === 0;

export function isAggregateSample(value: unknown): value is Sample {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== fields.length || !fields.every(field => Object.hasOwn(value, field))) return false;
  const { group, clicks, routes, depth, active, idle, engaged } = value as Record<string, unknown>;
  return typeof group === 'string' && groups.has(group)
    && bounded(clicks, countLimit) && bounded(routes, countLimit) && bounded(depth, 100, 25)
    && bounded(active, maxSeconds, 5) && bounded(idle, maxSeconds, 5) && active + idle <= maxSeconds
    && (engaged === 1 || (engaged === 0 && clicks === 0 && routes === 0 && depth === 0));
}
