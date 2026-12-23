import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterLines, parse, summarize } from './query.ts';
import { category } from './nearby.ts';
import { createAnalyticsPost } from '../../app/api/analytics/page-view/handler.ts';

const initial = { city: 'istanbul' };
test('unavailable Mersin departures are excluded and route notes survive', () => {
  const q = parse('Mersin 10M saatleri', initial);
  const result = summarize(
    { id: '0-0', code: '10M', name: 'Çarşı', href: '/otobus-hatlari/mersin' },
    [
      {
        name: 'Gidiş',
        stops: [],
        days: {
          'Hafta içi': [
            '06:10 (Servis Dışı)',
            '06:35',
            '07:00 (Takviye)',
            '08:00 (Arıza)',
            '09:20 (Servis Dışı, TOKİ)',
          ],
        },
      },
    ],
    q,
  );
  assert.match(result.text, /İlk 06:35 · Son 07:00 \(Takviye\)/);
  assert.doesNotMatch(result.more!, /06:10|08:00|09:20/);
});
test('scheduled hours keep direction, service day and line on follow-up', () => {
  const first = parse('500T son sefer kaçta?', initial);
  const next = parse('Peki ya pazar?', first.current);
  assert.equal(next.current.code, '500t');
  const reply = summarize(
    { id: '500T', code: '500T', href: '/otobus-hatlari/500t', name: 'Şifa' },
    [{ name: 'Şifa', stops: [], days: { Pazar: ['10:15', '24:30', '09:00'], 'Hafta içi': ['11:00'] } }],
    next,
  );
  assert.match(reply.text, /Son 00:30 \(ertesi gün\)/);
  assert.doesNotMatch(reply.text, /11:00/);
  assert.equal(parse('İzmir 5', next.current).current.day, undefined);
});
test('hyphenated codes and named variants', () => {
  for (const [text, code] of [
    ['E-10 son sefer', 'e10'],
    ['Konya 1-A', '1a'],
    ['19V-1 durakları', '19v1'],
    ['Ankara 101-1', '1011'],
  ]) {
    assert.equal(parse(text, initial).current.code, code);
  }
  const lines = ['İçerenköy Dudullu', 'Kayışdağı Dudullu'].map((name) => ({
    id: name,
    name,
    code: 'C70',
    href: '/',
  }));
  assert.equal(filterLines(lines, 'c70', []).length, 2);
  assert.equal(filterLines(lines, 'c70', ['icerenkoy']).length, 1);
});
test('nearby categories distinguish municipal parking and transit stations', () => {
  for (const [text, kind] of [
    ['en yakin ispark', 'ispark'],
    ['nerede otopark var', 'parking'],
    ['wc', 'toilet'],
    ['benzinlik', 'fuel'],
    ['nobetci eczane', 'pharmacy'],
    ['en yakin durak', 'stop'],
  ]) {
    assert.equal(category(text), kind);
  }
  assert.equal(category('marmaray kac durak'), undefined);
});
test('assistant analytics requires the existing session and sends no input or page data', async () => {
  const base = 'https://hizliulasim.com';
  const id = '5df9dc3a-27b3-4e50-878b-f9d04a4aa19b';
  const headers = {
    origin: base,
    'X-Hizliulasim-Analytics-Tab': id,
    'X-Hizliulasim-Analytics-Path': '/yol-tarifi',
  };
  const calls: Request[] = [];
  const post = createAnalyticsPost('assistant', {
    siteUrl: base,
    secret: 'for-test',
    wpApi: 'https://cms.example.org/wp-json',
    vercelRuntime: false,
    fetchImpl: async (input, init) => {
      calls.push(new Request(input, init));
      return new Response(null, { status: 204 });
    },
  });
  const check = (params: RequestInit) =>
    post(new Request(base + '/api/analytics/assistant', { method: 'POST', headers, ...params }));
  assert.equal((await check({ headers: { origin: base } })).status, 400);
  assert.equal((await check({ body: 'question' })).status, 400);
  assert.equal((await check({ headers: { ...headers, 'user-agent': 'Googlebot/2.1' } })).status, 204);
  assert.equal((await check({})).status, 204);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://cms.example.org/wp-json/hizliulasim/v1/analytics/assistant');
  assert.equal(calls[0].body, null);
  assert.equal(calls[0].headers.get('X-Hizliulasim-Analytics-Tab'), id);
  assert.equal(calls[0].headers.get('X-Hizliulasim-Analytics-Path'), null);
});
import { questionSample } from './report.ts';
import { questionPayload } from './statistics.ts';
import { answer } from './answer.ts';

test('chat groups equivalent questions and keeps resolved lines on follow-ups', async (t) => {
  const line = { code: '500T', id: '500T', name: 'Şifa', href: '/otobus-hatlari/500t' };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.includes('&id=')) return Response.json([{ name: 'Şifa', stops: [], days: { Pazar: ['09:00'] } }]);
    return Response.json([line]);
  });
  const signal = new AbortController().signal;
  for (const input of ['500T son sefer', '500T en son kaçta kalkıyor?']) {
    const r = await answer(input, initial, signal);
    assert.deepEqual(questionPayload(questionSample(input, r.context, r.reply)), {
      question: 'İstanbul · 500T · Son sefer kaçta?',
      result: 'ok',
    });
    const next = await answer('peki pazar', r.context, signal);
    assert.equal(
      questionPayload(questionSample('peki pazar', next.context, next.reply))?.question,
      'İstanbul · 500T · Pazar · Son sefer kaçta?',
    );
  }
  const missing = await answer('500T durakları', initial, signal);
  assert.equal(missing.reply.outcome, 'empty');
  const unknown = await answer('999X saatleri', initial, signal);
  assert.equal(unknown.reply.outcome, 'unknown');
  assert.equal(questionSample('999X saatleri', unknown.context, unknown.reply).line, '');
});
test('summaries exclude personal input and distinguish help requests and failures', () => {
  const context = { city: 'istanbul', stop: '208831', code: '123456', places: ['Ev adresi'] };
  const privateText = 'Adresim test@example.org 5551234567 40.987 29.123 208831';
  const meta = questionSample(privateText, context, { text: '', outcome: 'error' });
  assert.deepEqual(meta, { topic: 'stopLines', result: 'error', city: '', day: '', line: '', mini: false });
  for (const [text, topic, result] of [
    ['Yakında İSPARK', 'ispark', 'location'],
    ['Yol tarifi', 'directions', 'clarify'],
    ['Abonman ne kadar', 'monthly', 'unknown'],
    ['Nöbetçi eczane', 'pharmacy', 'empty'],
    ['En yakın durak', 'stop', 'timeout'],
    ['Canlı varışlar', 'live', 'login'],
  ] as const) {
    const stats = questionSample(text, initial, { text: '', outcome: result });
    assert.equal(stats.topic, topic);
    assert.equal(stats.result, result);
  }
});
test('anonymous assistant endpoint accepts only bounded enums, strips session and rejects text', async () => {
  const origin = 'https://hizliulasim.com';
  const calls: Request[] = [];
  const post = createAnalyticsPost('assistant-question', {
    siteUrl: origin,
    secret: 'test',
    wpApi: 'https://cms.example.org/wp-json',
    vercelRuntime: false,
    fetchImpl: async (input, init) => {
      calls.push(new Request(input, init));
      return new Response(null, { status: 204 });
    },
  });
  const send = (obj: object, source = origin, ua = 'Mozilla/5.0') =>
    post(
      new Request(origin + '/api/analytics/assistant-question', {
        method: 'POST',
        headers: {
          origin: source,
          'Content-Type': 'application/json',
          'User-Agent': ua,
          'X-Hizliulasim-Analytics-Tab': 'ignored',
        },
        body: JSON.stringify(obj),
      }),
    );
  const data = questionSample('En yakın tuvalet', initial, { text: '', outcome: 'location' });
  for (const bad of [
    { message: 'abc' },
    { topic: '__proto__' },
    { line: '05551234567', city: 'istanbul' },
    { city: 'bad' },
    { day: 'x' },
    { result: 'bad' },
    { lat: 38 },
    { line: 'text' },
    { mini: null },
    { question: 'x'.repeat(250) },
  ]) {
    assert.equal((await send({ ...data, ...bad })).status, 400);
  }
  assert.equal((await send(data, 'https://example.org')).status, 403);
  assert.equal((await send(data, origin, 'Googlebot/2.1')).status, 204);
  assert.equal((await send(data)).status, 204);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://cms.example.org/wp-json/hizliulasim/v1/analytics/assistant-question');
  assert.equal(calls[0].headers.has('X-Hizliulasim-Analytics-Tab'), false);
  assert.deepEqual(await calls[0].json(), { question: 'En yakın tuvalet nerede?', result: 'location' });
});
