import { getAnalyticsPublicPath } from '../../app/api/analytics/page-view/path.ts';

const checkPath = '/api/analytics/traffic-check';

// Do not add a visitor ID to anonymous interaction, click or choice reports.
// Only the send decision is shared in memory, including the first activity batch
// that React can schedule before the normal page-view request starts.
export function createStatisticsFilter(timeoutMs = 15_000) {
  let excluded = false;
  let ready = false;
  let waiting: Promise<void> | undefined;
  let release: (() => void) | undefined;

  function complete(omit: boolean) {
    excluded ||= omit;
    ready = true;
    release?.();
  }

  function allowed(): boolean | Promise<boolean> {
    if (ready) return !excluded;
    waiting ??= new Promise<void>((resolve) => {
      // A missing page counter or blocked check is inconclusive.
      const timeout = setTimeout(() => complete(false), timeoutMs);
      release = () => {
        clearTimeout(timeout);
        release = undefined;
        resolve();
      };
    });
    return waiting.then(() => !excluded);
  }

  return { complete, allowed };
}

const statistics = createStatisticsFilter();
export const canReportStatistics = statistics.allowed;

export async function reportAnonymousStatistic(
  endpoint: '/api/analytics/aggregate' | '/api/analytics/guide-map-click' | '/api/analytics/activity' | '/api/analytics/assistant-question',
  data: object,
  allowed = canReportStatistics,
) {
  const permission = allowed();
  if (!(typeof permission === 'boolean' ? permission : await permission)) return;
  await fetch(endpoint, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
    keepalive: true, cache: 'no-store', redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }).catch(() => {});
}

async function initBasicCheck() {
  const { initBotId } = await import('botid/client/core');
  // Only this optional POST needs a challenge. Never wrap the visitor counter in it.
  initBotId({ protect: [{ path: checkPath, method: 'POST', advancedOptions: { checkLevel: 'basic' } }] });
}

export function createTrafficObserver({
  init = initBasicCheck,
  currentPath = () => window.location.pathname,
  send = (url: string, options: RequestInit) => window.fetch(url, options),
  complete = statistics.complete,
} = {}) {
  let initialized: Promise<void> | undefined;
  let lastAttempt: string | undefined;
  let istanbulDay: Intl.DateTimeFormat | undefined;

  return async function observe(response: Response, id: string, now = Date.now()) {
    // A later page (or heartbeat) can reveal a scan after the initial Basic check.
    if (response.status === 204 && response.headers.get('X-Hizliulasim-Analytics-Events') === 'omit') {
      complete(true);
      return;
    }
    if (response.status !== 204 || response.headers.get('X-Hizliulasim-Analytics-Check') !== 'basic'
      || !getAnalyticsPublicPath(currentPath())) {
      if (!lastAttempt) complete(false);
      return;
    }

    // In-memory only. The CMS deduplicates multiple documents sharing a browser session.
    try {
      istanbulDay ??= new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' });
      const attempt = istanbulDay.format(now) + '/' + id;
      if (lastAttempt === attempt) return;
      lastAttempt = attempt;
      await (initialized ??= init());
      if (!getAnalyticsPublicPath(currentPath())) {
        lastAttempt = undefined;
        complete(false);
        return;
      }
      const result = await send(checkPath, {
        method: 'POST',
        body: id,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
      });
      complete(result.status === 204 && result.headers.get('X-Hizliulasim-Analytics-Events') === 'omit');
    } catch {
      complete(false);
      // A blocked challenge or interrupted navigation must not trigger another page view.
    }
  };
}

export const observeTraffic = createTrafficObserver();
