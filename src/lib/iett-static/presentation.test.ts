import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatIettFreshness, parseIettFreshnessHeaders, scheduleDataLabel } from './presentation.ts';

test('parses current package freshness headers and formats a Turkish update time', () => {
  const headers = new Headers({
    'X-Hizliulasim-Data-Source': 'iett-current',
    'X-Hizliulasim-Data-Version': '20261113T090000Z_aabbccddeeff0011',
    'X-Hizliulasim-Data-Generated-At': '2026-11-13T09:00:00Z',
  });
  const freshness = parseIettFreshnessHeaders(headers);
  assert.deepEqual(freshness, {
    source: 'current', version: '20261113T090000Z_aabbccddeeff0011', generatedAt: '2026-11-13T09:00:00Z',
  });
  const formatted = formatIettFreshness(freshness);
  assert.ok(formatted);
  assert.match(formatted, /^Veri güncellemesi: 13 Kasım 2026 /u);
});

test('labels the previous verified package without exposing a runtime fallback state', () => {
  const previous = formatIettFreshness({ source: 'previous', version: 'v1', generatedAt: '2026-11-12T09:00:00Z' });
  assert.ok(previous);
  assert.match(previous, /Önceki doğrulanmış veri/u);
  assert.equal(scheduleDataLabel, 'Planlanan');
});

test('the current stop check is dated separately from the immutable timetable package', () => {
  const headers = new Headers({
    'X-Hizliulasim-Data-Source': 'iett-current',
    'X-Hizliulasim-Data-Version': 'v1',
    'X-Hizliulasim-Data-Generated-At': '2026-12-14T17:58:13Z',
    'X-Hizliulasim-Network-Checked-At': '2027-01-01T12:58:39Z',
  });
  const text = formatIettFreshness(parseIettFreshnessHeaders(headers));
  assert.match(text!, /durak kontrolü: 1 Ocak 2027 .*Temel veri paketi: 14 Aralık 2026/u);
  headers.set('X-Hizliulasim-Network-Checked-At', 'invalid');
  assert.equal(parseIettFreshnessHeaders(headers)?.networkCheckedAt, undefined);
});

test('rejects malformed freshness headers', () => {
  assert.equal(parseIettFreshnessHeaders(new Headers({ 'X-Hizliulasim-Data-Source': 'live' })), null);
  assert.equal(parseIettFreshnessHeaders(new Headers({ 'X-Hizliulasim-Data-Source': 'iett-legacy' })), null);
  assert.equal(parseIettFreshnessHeaders(new Headers({
    'X-Hizliulasim-Data-Source': 'iett-current',
    'X-Hizliulasim-Data-Generated-At': 'not-a-date',
  })), null);
});
