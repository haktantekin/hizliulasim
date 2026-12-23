import { getAnalyticsPublicPath } from '../page-view/path.ts';
import { isAnalyticsSource } from '../page-view/source.ts';
import { isAggregateSample } from '../../../../lib/aggregateSample.ts';
import { questionPayload } from '../../../../lib/assistant/statistics.ts';

const tabPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const kinds = new Set([
  'view', 'link', 'external', 'scroll', 'idle', 'resume', 'route_search', 'route_result',
  'map_open', 'stop', 'line', 'schedule', 'favorite', 'guide_read', 'hidden',
]);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const bounded = (value: unknown, max: number, min = 0) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const choice = (value: unknown) => value === 'accepted' || value === 'rejected';
const path = (value: unknown) => typeof value === 'string' && getAnalyticsPublicPath(value) === value;

function validEvent(event: unknown) {
  if (!record(event) || typeof event.kind !== 'string' || !kinds.has(event.kind)
    || !bounded(event.ago, 60)) return false;
  return event.kind === 'link' && Object.hasOwn(event, 'target')
    ? Object.keys(event).length === 3 && path(event.target)
    : Object.keys(event).length === 2;
}

// Do not pass arbitrary fields (including query strings, free text or coordinates) to the CMS.
function allowed(data: unknown) {
  if (!record(data)) return false;
  const size = Object.keys(data).length;
  if (data.type === 'choice') return size === 3 && choice(data.choice) && choice(data.map);
  if (typeof data.tab !== 'string' || !tabPattern.test(data.tab)) return false;
  if (data.type === 'forget') return size === 2;
  return data.type === 'activity' && size === 10 && path(data.path)
    && typeof data.source === 'string' && isAnalyticsSource(data.source)
    && bounded(data.seq, 999999999, 1) && bounded(data.active, 86400)
    && bounded(data.idle, 86400) && bounded(data.idleFor, 86400) && bounded(data.scroll, 100)
    && Array.isArray(data.events) && data.events.length <= 12 && data.events.every(validEvent);
}

export type AnalyticsBodyEvent = 'activity' | 'aggregate' | 'guide-map-click' | 'assistant-question';
const bodyLimits: Record<AnalyticsBodyEvent, number> = { activity: 6144, aggregate: 512, 'guide-map-click': 32, 'assistant-question': 192 };

export async function readActivity(request: Request, event: AnalyticsBodyEvent = 'activity') {
  const maxBytes = bodyLimits[event];
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
    || Number(request.headers.get('content-length')) > maxBytes || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const data: unknown = JSON.parse(text);
    if (event === 'assistant-question') {
      if (!record(data) || text.split(':').length !== 7) return null;
      return questionPayload(data);
    }
    // Both generations are flat. No allowed value contains a colon.
    if (event === 'aggregate' && (!record(data) || text.split(':').length !== Object.keys(data).length + 1)) return null;
    if (event === 'guide-map-click') {
      if (text.split(':').length !== 2 || !record(data) || (data.provider !== 'google' && data.provider !== 'yandex')) return null;
      return { provider: data.provider };
    }
    const valid = event === 'aggregate' ? isAggregateSample(data) : allowed(data);
    return valid ? data : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
