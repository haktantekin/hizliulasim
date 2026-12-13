import assert from 'node:assert/strict';
import test from 'node:test';
import { afterLastDeparture, defaultNightDeparture, eveningDate, getNightInputError, isNightDeparture } from './night-time.ts';

const at = (value: string) => Date.parse(value + ':00+03:00');

test('night dates follow Istanbul, even on the first morning of a new year', () => {
  assert.equal(eveningDate(at('2027-01-01T04:59')), '2026-12-31');
  assert.equal(eveningDate(at('2027-01-01T05:00')), '2027-01-01');
  for (const h of ['18:00', '04:59', '00:00']) assert.equal(isNightDeparture(at('2026-12-13T' + h)), true);
  for (const h of ['17:59', '05:00']) assert.equal(isNightDeparture(at('2026-12-13T' + h)), false);
});

test('suggest a time after a missed evening trip, or a real future time for a night line', () => {
  const noon = at('2026-12-13T12:00');
  assert.equal(defaultNightDeparture(noon, at('2026-12-13T21:20')), at('2026-12-13T21:21'));
  assert.equal(defaultNightDeparture(noon, at('2026-12-14T04:54')), at('2026-12-14T01:00'));
  assert.equal(defaultNightDeparture(at('2026-12-13T23:59'), null), at('2026-12-14T00:01'));
  assert.equal(defaultNightDeparture(at('2026-12-14T01:20'), null), at('2026-12-14T01:22'));
  assert.equal(afterLastDeparture(at('2026-12-13T23:59'), noon), at('2026-12-14T00:00'));
  assert.equal(afterLastDeparture(at('2026-12-14T04:59'), noon), undefined);
});

test('reject elapsed times, daytime and far future searches', () => {
  const now = at('2026-12-13T20:00');
  for (const time of [undefined, now, now - 1, at('2026-12-14T16:00'), at('2026-12-20T20:01')]) {
    assert.ok(getNightInputError(time, now));
  }
  assert.equal(getNightInputError(at('2026-12-20T20:00'), now), undefined);
  assert.equal(afterLastDeparture(now - 60_000, now), undefined);
});
