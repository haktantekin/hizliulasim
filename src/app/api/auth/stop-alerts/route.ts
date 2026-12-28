import { readStopPage } from '@/components/bus/iett-page-data';
import { iett19vPatterns } from '@/components/bus/bus-route-variants';
import { busChoices, validDirection } from '@/lib/transit/favorite-bus';
import { getStaticRouteStops } from '@/services/iett-static';
import { validStopRule, type StopRule } from '@/lib/transit/stop-alerts';
import { fetchIettStopArrivals } from '@/services/iett-stop-arrivals';
import { getLiveIettToken, verifyLiveIettSession } from '@/services/iett-live';
import { AlertServiceError, alertStore, deviceId, pushSettings, validEndpoint, validPush } from '@/services/stop-alerts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request) {
  const token = getLiveIettToken(request);
  if (!token) return json({}, 401);
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (!origin || (origin !== new URL(request.url).origin && origin !== (process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com'))
    || (site && site !== 'same-origin')) return json({}, 403);
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json'
    || Number(request.headers.get('content-length')) > 6000) return json({}, 400);
  const text = await request.text();
  if (text.length > 6000) return json({}, 400);
  let body;
  try { body = JSON.parse(text); } catch { return json({}, 400); }
  if (!body || !Number.isSafeInteger(body.userId) || body.userId < 1) return json({}, 400);
  if (body.action === 'disconnect') {
    if (!validEndpoint(body.endpoint)) return json({}, 400);
    try {
      await alertStore({ action: 'disconnect', userId: body.userId, device: deviceId(body.endpoint) }, token);
      return json({ ok: true });
    } catch {
      return json({}, 503);
    }
  }
  if (typeof body.stopCode !== 'string'
    || !/^\d{1,12}$/u.test(body.stopCode) || !['list', 'save', 'remove'].includes(body.action)) return json({}, 400);
  const { action, userId, stopCode, lineCode, rule, subscription } = body;
  const endpoint = action === 'save' ? subscription?.endpoint : body.endpoint;
  if (endpoint != null && !validEndpoint(endpoint)) return json({}, 400);
  if (action === 'remove' && body.direction !== undefined && !validDirection(body.direction)) return json({}, 400);
  if (action === 'remove' && (!endpoint || typeof lineCode !== 'string' || !/^[0-9A-ZÇĞİÖŞÜ-]{1,32}$/u.test(lineCode))) return json({}, 400);
  if (action === 'save' && (!validPush(subscription) || !validStopRule(rule) || rule.stopCode !== stopCode)) return json({}, 400);
  try {
    const settings = pushSettings();
    const common = { action, userId, stopCode, device: endpoint ? deviceId(endpoint) : '' };
    const store = async (params: object) => {
      const { rules } = await alertStore<{ rules: StopRule[] }>({ ...common, ...params }, token);
      return rules.filter(item => validStopRule(item) && item.stopCode === stopCode);
    };
    if (action === 'remove') return json({ rules: await store({ lineCode, direction: body.direction }) });
    const session = await verifyLiveIettSession(token);
    if (session !== 'valid') return json({}, session === 'invalid' ? 401 : 503);
    const [stop, existing] = await Promise.all([
      readStopPage(stopCode),
      endpoint && settings ? store({ action: 'list' }) : [],
    ]);
    const entries = stop?.lines.flatMap(line => {
      if (line.hatKodu === '19V') {
        const variants = iett19vPatterns.filter(p => p.direction === line.yon && p.stops.some(s => s.DURAKKODU === stopCode));
        if (variants.length) return variants.map(p => [p.displayCode, p.title] as const);
      }
      return [[line.hatKodu, line.hatAdi] as const];
    }) ?? [];
    // A live service may be missing from the weekly catalogue. Keep existing
    // selections editable even after the last vehicle leaves the board.
    const options = new Map<string, string>(entries);
    for (const entry of existing) {
      if (!options.has(entry.lineCode)) options.set(entry.lineCode, 'Kayıtlı hat');
    }
    if (stop && (action === 'list' || !options.has(rule.lineCode))) {
      const board = await fetchIettStopArrivals(stopCode, Infinity).catch(() => null);
      for (const arrival of board?.arrivals ?? []) {
        if (!options.has(arrival.lineCode)) options.set(arrival.lineCode, arrival.direction + ' yönü · Canlı');
      }
    }
    const lines = [...options].map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true }));
    if (action === 'list') {
      return json({ lines, publicKey: settings?.publicKey ?? null, rules: existing });
    }
    if (!settings) return json({}, 503);
    if (!stop || !lines.some(line => line.code === rule.lineCode)) return json({}, 400);
    const { minutes, weekdays, direction } = rule;
    if (direction) {
      const rows = ['19V', '19V-1'].includes(rule.lineCode)
        ? iett19vPatterns.filter(pattern => pattern.displayCode === rule.lineCode).flatMap(pattern => pattern.stops)
        : (await getStaticRouteStops(rule.lineCode)).data;
      if (!busChoices(rule.lineCode, rows).some(bus => bus.stopCode === stopCode && bus.direction === direction)) {
        return json({}, 400);
      }
    }
    return json({ rules: await store({
      name: stop.name, lineCode: rule.lineCode, direction, subscription: { endpoint, keys: {
        auth: subscription.keys.auth, p256dh: subscription.keys.p256dh,
      } },
      rule: { stopCode, lineCode: rule.lineCode, minutes, direction,
        weekdays: weekdays && { start: weekdays.start, end: weekdays.end, days: weekdays.days } },
    }) });
  } catch (error) {
    return json({}, error instanceof AlertServiceError ? error.status : 503);
  }
}
