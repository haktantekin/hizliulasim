import { unstable_cache } from 'next/cache';
import { loadIettAlertBarAlerts } from './iett-alert-bar.ts';
import { getIstanbulLines } from './bus-directory';

export const getCachedIettAlertBarAlerts = unstable_cache(
  async () => {
    const alerts = await loadIettAlertBarAlerts();
    if (!alerts.length || alerts.every(({ HATKODU }) => HATKODU === 'GENEL')) return alerts;
    const directory = await getIstanbulLines().catch(() => null);
    if (!directory) return alerts;
    const codes = new Set(directory.lines.map(({ code }) => code));
    return alerts.map((alert) => ({
      ...alert,
      hasPublishedLine: codes.has(alert.HATKODU),
    }));
  },
  ['iett-alert-bar-alerts-v2'],
  { revalidate: 300, tags: ['iett-alerts'] },
);
