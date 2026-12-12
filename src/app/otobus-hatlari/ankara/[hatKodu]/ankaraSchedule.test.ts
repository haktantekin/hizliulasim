import assert from 'node:assert/strict';
import test from 'node:test';
import type { EgoBusDetail } from '../../../../lib/egoBus.ts';
import { withEgoDepartures } from './ankaraSchedule.ts';

const line: EgoBusDetail = {
  code: '262', name: 'BAĞLUM-OVACIK', departures: [[], [], []], scheduleNote: '',
  stops: [{ order: 1, code: '21352', name: 'BAĞLUM HAREKET NOKTASI', address: 'Hisar' }],
};

function response(code = line.code, name = line.name, value = '08:30 -') {
  return new Response('<table class="hs-kv"><tr><td>Hat No</td><td>:</td><td>' + code + '</td></tr>'
    + '<tr><td>Hat Adı</td><td>:</td><td>' + name + '</td></tr></table>'
    + '<table class="hs-table"><tr><th>Hafta içi</th><th>Cumartesi</th><th>Pazar</th></tr>'
    + '<tr><td>' + value + '</td><td>09:30 EK SEFER</td><td></td></tr></table>');
}

test('a Saturday-only service is kept as supplied without contacting EGO', async () => {
  const weekend: EgoBusDetail = { ...line, departures: [[], ['06:45 -'], []] };
  let calls = 0;
  assert.equal(await withEgoDepartures(weekend, async () => { calls++; return response(); }), weekend);
  assert.equal(calls, 0);
});

test('an empty timetable can use verified EGO entries while retaining the original stop data', async () => {
  let requestUrl = '';
  const result = await withEgoDepartures(line, async url => { requestUrl = String(url); return response(); });
  assert.equal(requestUrl, 'https://www.ego.gov.tr/tr/hareketsaatleri?hat_no=262');
  assert.deepEqual(result.departures, [['08:30 -'], ['09:30 EK SEFER'], []]);
  assert.equal(result.stops, line.stops);
});

test('unknown, invalid, conflicting or unavailable EGO data never becomes a timetable', async () => {
  for (const unavailable of [
    async () => response('261'), async () => response('262', 'BAŞKA HAT'),
    async () => response('262', line.name, '29:80'), async () => new Response('', { status: 503 }),
    async () => new Response('<p>unavailable</p>'), async () => { throw new Error('offline'); },
  ]) assert.equal(await withEgoDepartures(line, unavailable), line);
});
