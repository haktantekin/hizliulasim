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
