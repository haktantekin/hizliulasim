import { getAnalyticsPublicPath } from '../../app/api/analytics/page-view/path.ts';

const checkPath = '/api/analytics/traffic-check';

async function initBasicCheck() {
  const { initBotId } = await import('botid/client/core');
  // Only this optional POST needs a challenge. Never wrap the visitor counter in it.
  initBotId({ protect: [{ path: checkPath, method: 'POST', advancedOptions: { checkLevel: 'basic' } }] });
}

export function createTrafficObserver({
  init = initBasicCheck,
  currentPath = () => window.location.pathname,
  send = (url: string, options: RequestInit) => window.fetch(url, options),
} = {}) {
  let initialized: Promise<void> | undefined;
  let lastAttempt: string | undefined;
  let istanbulDay: Intl.DateTimeFormat | undefined;

  return async function observe(response: Response, id: string, now = Date.now()) {
    if (response.status !== 204 || response.headers.get('X-Hizliulasim-Analytics-Check') !== 'basic'
      || !getAnalyticsPublicPath(currentPath())) return;

    // In-memory only. The CMS deduplicates multiple documents sharing a browser session.
    try {
      istanbulDay ??= new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' });
      const attempt = istanbulDay.format(now) + '/' + id;
      if (lastAttempt === attempt) return;
      lastAttempt = attempt;
      await (initialized ??= init());
      if (!getAnalyticsPublicPath(currentPath())) return;
      await send(checkPath, {
        method: 'POST',
        body: id,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      // A blocked challenge or interrupted navigation must not trigger another page view.
    }
  };
}

export const observeTraffic = createTrafficObserver();
