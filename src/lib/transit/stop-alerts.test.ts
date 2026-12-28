import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { enablePush } from './stop-alert-device.ts';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { alertMinutes, inAlertWindow, matchApproaches, validStopRule, type StopRule } from './stop-alerts.ts';
import { dispatchStopAlerts, type AlertJob } from '../../services/dispatch-stop-alerts.ts';
import { validEndpoint, validPush } from '../../services/stop-alerts.ts';
import { parseIettStopArrivals } from '../../services/iett-stop-arrivals.ts';
import { createLiveArrivalsHandler } from '../../app/api/transit/nearby-departures/live/handler.ts';

const now = Date.parse('2026-12-28T07:35:00+03:00');
const minute = 60000;
const iso = (n: number) => new Date(n).toISOString();
const rule: StopRule = { stopCode: '222491', lineCode: '19V', minutes: 10, weekdays: { start: '07:00', end: '09:00' } };
const vehicle = (minutes: number, lineCode = '19V', direction = 'Kadıköy') =>
  ({ lineCode, direction, estimatedAt: iso(now + minutes * minute) });
const board = (...minutes: number[]) => ({ updatedAt: iso(now), arrivals: minutes.map(n => vehicle(n)) });
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
  keys: { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') },
};
const job: AlertJob = { id: 1, subscription, rule, tracks: [], name: 'Bakkal' };

for (const minutes of alertMinutes) {
  test(minutes + ' dakika sınırı dahil, geçmiş ve henüz yaklaşmayan araçlar hariç', () => {
    const current = { ...rule, minutes };
    assert.ok(validStopRule(current));
    const result = matchApproaches(current, board(-1, 0, minutes, minutes + 1), [], now)!;
    assert.deepEqual(result.due.map(x => x.eta), [now + minutes * minute]);
  });
}

test('İstanbul yerel zamanı ile hafta içi başlangıç dahil, bitiş ve hafta sonu hariç', () => {
  for (const [time, expected] of [
    ['2026-12-28T04:00Z', true], ['2026-12-28T06:00Z', false], ['2026-12-28T03:59Z', false],
    ['2027-01-01T05:00Z', true], ['2027-01-02T05:00Z', false], ['2027-01-03T05:00Z', false],
  ] as const) assert.equal(inAlertWindow(rule, Date.parse(time)), expected);
  assert.ok(inAlertWindow({ ...rule, weekdays: null }, Date.parse('2027-01-02T05:00Z')));
  for (const change of [{ minutes: 3 }, { lineCode: '*'}, { stopCode: 'abc' }, { weekdays: {} },
    { weekdays: { start: '9:00', end: '12:00' } }, { weekdays: { start: '09:00', end: '09:00' } },
    { weekdays: { start: '17:00', end: '08:00' } }]) assert.equal(validStopRule({ ...rule, ...change }), false);
});

test('Her ayrı araç uyarılır, ETA değişimi ve kısa veri kesintisi yinelenen uyarı üretmez', () => {
  const first = matchApproaches(rule, board(5, 9, 12), [], now)!;
  assert.equal(first.due.length, 2);
  first.due.forEach(x => { x.sent = true; });
  const missing = matchApproaches(rule, { updatedAt: iso(now + minute), arrivals: [] }, first.tracks, now + minute)!;
  const next = matchApproaches(rule, { ...board(6, 9, 12), updatedAt: iso(now + 2 * minute) }, missing.tracks, now + 2 * minute)!;
  assert.deepEqual(next.due.map(x => x.eta), [now + 12 * minute]);
});

test('19V-1 ile 19V ayrı, aynı dakika farklı yönler ayrı, eski tahminler geçersiz', () => {
  const input = board(5);
  input.arrivals.push(vehicle(5, '19V-1'), vehicle(5, '19V', 'Samandıra'));
  assert.equal(matchApproaches(rule, input, [], now)?.due.length, 2);
  assert.equal(matchApproaches({ ...rule, lineCode: '19V-1' }, input, [], now)?.due.length, 1);
  assert.equal(matchApproaches(rule, input, [], now + minute + 1), null);
  assert.equal(matchApproaches(rule, { ...input, updatedAt: 'bad' }, [], now), null);
});

test('Tek seferde en yakın araç, hafta içinde her araç, durak için tek sorgu', async () => {
  const messages: string[] = [];
  let requests = 0;
  const { stats, results } = await dispatchStopAlerts([job, { ...job, id: 2, rule: { ...rule, weekdays: null } }], {
    now: () => now,
    load: async (code, limit) => { requests++; assert.equal(limit, Infinity); assert.equal(code, '222491'); return board(4, 8, 11); },
    send: async (_, message, ttl) => {
      assert.equal(message.url, '/otobus-duraklari/bakkal-222491');
      assert.equal(ttl, 60);
      messages.push(message.body);
    },
  });
  assert.equal(requests, 1);
  assert.equal(stats.sent, 3);
  assert.equal(messages.filter(x => x.includes('4 dakika')).length, 2);
  assert.equal(results.find(r => r.id === 2)?.remove, true);
  assert.deepEqual(results.find(r => r.id === 1)?.tracks?.map(x => x.sent), [true, true, false]);
});

test('Geçici hata tekrar denenebilir, iptal edilen abonelik ve veri kesintisi ayrılır', async () => {
  for (const statusCode of [404, 410, 503]) {
    const { results } = await dispatchStopAlerts([job], {
      now: () => now, load: async () => board(5), send: async () => { throw { statusCode }; },
    });
    assert.equal(results[0].expired ?? false, statusCode !== 503);
    assert.equal(results[0].tracks?.[0].sent, false);
  }
  const result = await dispatchStopAlerts([job], {
    now: () => now, load: async () => { throw Error(); }, send: async () => assert.fail(),
  });
  assert.equal(result.results.length, 0);
  assert.equal(result.stats.failed, 1);
});

test('Yalnızca geçerli push sağlayıcılarına gönderilir', () => {
  assert.ok(validPush(subscription));
  assert.ok(validEndpoint('https://web.push.apple.com/Q1'));
  assert.ok(validEndpoint('https://updates.push.services.mozilla.com/wpush/v2/AA'));
  assert.ok(validEndpoint('https://fcm.googleapis.com/wp/abc:def-xy'));
  for (const bad of ['http://127.0.0.1/private', 'https://web.push.apple.com.evil.test/q', 'https://test@web.push.apple.com/q',
    'https://fcm.googleapis.com/other', 'https://web.push.apple.com:9000/abc']) assert.equal(validEndpoint(bad), false);
  assert.equal(validPush({ ...subscription, keys: {} }), false);
});

test('İETT ekranı dört satır, bildirimler tüm geçerli canlı tahminleri okur', async () => {
  const html = '<div class="departure-times-header"></div><div class="line-list">' +
    [1, 2, 3, 4, 5, 6].map(n => '<div class="line-item"><div class="content"><span>19V</span><p>Kartal - Kadıköy <b>(07:' +
      (35 + n) + ') ' + n + ' dk' + (n === 6 ? ' B' : '') + '</b></p></div></div>').join('') + '</div>';
  assert.equal(parseIettStopArrivals(html, now).length, 4);
  const serve = createLiveArrivalsHandler({ verifySession: async () => 'valid', now: () => now,
    loadArrivals: async (_, limit) => ({ updatedAt: iso(now), arrivals: parseIettStopArrivals(html, now, limit) }) });
  const url = 'https://test.invalid/?stopCodes=222491';
  const options = { headers: { cookie: 'auth_token=local' } };
  assert.equal((await serve(new Request(url + '&scope=alerts'))).status, 401);
  assert.equal((await serve(new Request(url + '&scope=directions'))).status, 401);
  assert.equal((await (await serve(new Request(url + '&scope=directions', options))).json()).stops[0].arrivals.length, 5);
  assert.equal((await (await serve(new Request(url, options))).json()).stops[0].arrivals.length, 4);
  assert.equal((await (await serve(new Request(url + '&scope=alerts', options))).json()).stops[0].arrivals.length, 5);
});

test('Çevrimdışı görüntüleyici korunur, bildirime basınca yalnızca geçerli durak açılır', async () => {
  const events = new Map<string, (e: object) => void>();
  const shown: string[] = [];
  const opened: string[] = [];
  const self = {
    addEventListener: (key: string, fn: (e: object) => void) => events.set(key, fn),
    registration: { showNotification: (title: string) => shown.push(title) },
    clients: { openWindow: (url: string) => opened.push(url) },
  };
  runInNewContext(readFileSync('public/yol-tarifi-offline-worker.js', 'utf8'), { self });
  assert.ok(events.has('fetch'));
  const path = '/otobus-duraklari/bakkal-222491';
  for (const url of [path, '//test.invalid/path', '/otobus-duraklari/../../test']) {
    events.get('push')!({ data: { json: () => ({ url, title: 'Bakkal', eta: Date.now() + minute }) }, waitUntil() {} });
    events.get('notificationclick')!({ notification: { data: { url }, close() {} }, waitUntil() {} });
  }
  assert.deepEqual(shown, ['Bakkal']);
  assert.deepEqual(opened, [path]);
});

test('Bildirim izni reddedilince servis çalışanı ve abonelik başlatılmaz', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Notification');
  try {
    Object.defineProperty(globalThis, 'Notification', { configurable: true, value: {
      permission: 'default', requestPermission: async () => 'denied',
    } });
    await assert.rejects(enablePush('test'), /izin/i);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'Notification', descriptor);
    else Reflect.deleteProperty(globalThis, 'Notification');
  }
});

test('VAPID ile şifreli bildirim paketi yerelde oluşturulur', () => {
  const sub = { ...subscription, keys: { ...subscription.keys, p256dh: generateVAPIDKeys().publicKey } };
  const request = generateRequestDetails(sub, JSON.stringify({ title: 'Bakkal' }), {
    vapidDetails: { subject: 'https://hizliulasim.com', ...generateVAPIDKeys() }, TTL: 60, urgency: 'high', timeout: 5000,
  });
  assert.equal(request.headers['Content-Encoding'], 'aes128gcm');
  assert.ok(request.headers.Authorization);
  assert.equal(String(request.headers.TTL), '60');
  assert.equal(request.endpoint, sub.endpoint);
});
