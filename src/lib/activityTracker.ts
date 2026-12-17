import { getAnalyticsPublicPath } from '../app/api/analytics/page-view/path.ts';
import type { AnalyticsSource } from '../app/api/analytics/page-view/source.ts';

const actions = ['route_search', 'route_result', 'map_open', 'favorite', 'schedule', 'line', 'stop'] as const;
type Action = typeof actions[number];
type Kind = Action | 'view' | 'link' | 'external' | 'scroll' | 'idle' | 'resume' | 'guide_read' | 'hidden';
type Pending = { kind: Kind; at: number; target?: string };
const idleAfter = 30_000;
const seconds = (ms: number) => Math.min(86_400, Math.floor(Math.max(ms, 0) / 1000));

export function createActivitySession(tab: string, source: AnalyticsSource) {
  let seq = 0;

  function page(pathname: string, start: number) {
    const path = getAnalyticsPublicPath(pathname);
    if (!path) return null;
    const events: Pending[] = [];
    let last = start;
    let lastReport = start;
    let active = 0;
    let idle = 0;
    let idleFor = 0;
    let scroll = 0;
    let guideRead = false;
    let hidden = false;

    function push(kind: Kind, at: number, target?: string) {
      // Fast swipes may cross several depth thresholds in one gesture.
      const previous = events.at(-1);
      if (kind === 'scroll' && previous?.kind === 'scroll' && at - previous.at < 1000) {
        previous.at = at;
        return;
      }
      // Bound bursts without forwarding labels, form contents, or raw destinations.
      if (events.length >= 12) events.shift();
      events.push(target ? { kind, at, target } : { kind, at });
    }

    function advance(now: number) {
      if (hidden) return;
      const elapsed = Math.max(0, now - last);
      const engaged = Math.min(elapsed, Math.max(0, idleAfter - idleFor));
      active += engaged;
      idle += elapsed - engaged;
      if (idleFor < idleAfter && idleFor + elapsed >= idleAfter) push('idle', last + engaged);
      idleFor += elapsed;
      last = now;
    }

    function interact(now: number) {
      if (hidden) return;
      advance(now);
      if (idleFor >= idleAfter) push('resume', now);
      idleFor = 0;
    }

    function action(kind: unknown, now: number) {
      if (hidden || !actions.some(value => value === kind)) return;
      // A result or an automatically opened map is not an input gesture.
      advance(now);
      push(kind as Action, now);
    }

    function click(href: string, origin: string, now: number) {
      if (hidden) return;
      let url: URL;
      try { url = new URL(href, origin); } catch { return; }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
      interact(now);
      if (url.origin !== origin) return push('external', now);
      const target = getAnalyticsPublicPath(url.pathname);
      if (!target) return;
      push('link', now, target);
      if (target.startsWith('/otobus-duraklari/')) push('stop', now);
      if (/^\/(?:otobus-hatlari|minibus-hatlari|rayli-sistemler)\//.test(target)
        && !/^\/otobus-hatlari\/(?:istanbul|ankara|izmir)$/.test(target)) push('line', now);
    }

    function depth(percent: number, now: number) {
      if (hidden || !Number.isFinite(percent)) return;
      interact(now);
      const next = Math.max(scroll, Math.min(100, Math.floor(percent)));
      if (Math.floor(next / 25) > Math.floor(scroll / 25)) push('scroll', now);
      scroll = next;
    }

    function visibility(visible: boolean, now: number) {
      if (visible !== hidden) return;
      if (visible) {
        last = now;
        idleFor = 0;
        hidden = false;
        push('resume', now);
      } else {
        advance(now);
        hidden = true;
        push('hidden', now);
      }
    }

    function batch(now: number, isArticle = false, force = false) {
      advance(now);
      if (!guideRead && isArticle && path?.startsWith('/ulasim-rehberi/') && active >= 30_000 && scroll >= 75) {
        guideRead = true;
        // Keep the visibility transition last when a qualifying page is hidden.
        const transition = hidden && events.at(-1)?.kind === 'hidden' ? events.pop() : null;
        push('guide_read', now);
        if (transition) push('hidden', transition.at);
      }
      if (!force && !events.length && (hidden || (idleFor >= idleAfter && now - lastReport < 60_000))) return null;
      lastReport = now;
      return {
        type: 'activity' as const, tab, seq: ++seq, path, source,
        active: seconds(active), idle: seconds(idle), idleFor: seconds(idleFor), scroll,
        events: events.splice(0).map(({ at, ...event }) => ({ ...event, ago: Math.min(60, seconds(now - at)) })),
      };
    }

    push('view', start);
    if (path.startsWith('/saat-bilgileri/')) push('schedule', start);
    return { interact, click, action, depth, visibility, batch };
  }

  return { page, forget: () => ({ type: 'forget' as const, tab }) };
}

type Session = ReturnType<typeof createActivitySession>;
type Page = NonNullable<ReturnType<Session['page']>>;
type Batch = NonNullable<ReturnType<Page['batch']>>;

export function createActivitySender(allowed: () => boolean | Promise<boolean> = () => true) {
  const queue: Batch[] = [];
  let busy = false;
  let revoked = false;

  async function send(data: Batch | ReturnType<Session['forget']>): Promise<number> {
    if (data.type !== 'forget') {
      const permission = allowed();
      if (!(typeof permission === 'boolean' ? permission : await permission) || revoked) return 204;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await fetch('/api/analytics/activity', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data), credentials: 'omit', referrerPolicy: 'no-referrer',
        keepalive: true, redirect: 'error', signal: controller.signal,
      });
      return response.status;
    } catch {
      return 0;
    } finally {
      clearTimeout(timer);
    }
  }

  async function report(data: Batch | ReturnType<Session['forget']> | null, unloading = false) {
    if (!data || revoked) return;
    if (data.type === 'forget') {
      revoked = true;
      queue.length = 0;
      const status = await send(data);
      // The deletion is idempotent. Never replay tracking events or bypass a 4xx rejection.
      if (status === 0 || status >= 500) await send(data);
      return;
    }
    // A disappearing document cannot wait for another fetch to finish.
    if (unloading) {
      queue.length = 0;
      await send(data);
      return;
    }
    if (queue.length >= 4) queue.shift();
    queue.push(data);
    if (busy) return;
    busy = true;
    while (queue.length) await send(queue.shift()!);
    busy = false;
  }

  return report;
}
