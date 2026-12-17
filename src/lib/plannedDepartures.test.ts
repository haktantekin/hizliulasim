import test from 'node:test';
import assert from 'node:assert/strict';
import { plannedTimes, serviceClock, upcoming } from './plannedDepartures.ts';

test('Istanbul midnight rolls weekday, Saturday and Sunday independently of device timezone', () => {
  const codes = [18, 19, 20].map(d => serviceClock(Date.parse('2026-12-' + d + 'T21:00:00Z')));
  assert.deepEqual(codes.map(c => c.day), ['I', 'P', 'C']);
  assert.deepEqual(codes.map(c => c.previousDay), ['C', 'I', 'P']);
  assert.ok(codes.every(c => c.minute === 0));
});
test('terminal departures use only published times of this civil day and last service carryovers', () => {
  const times = plannedTimes(['1:03','00:20','01:03','10:30','25:32','—','67:99','23:01'], ['24:35','23:55','25:03']);
  assert.deepEqual(upcoming(times, 20).map(x => x.time), ['00:20', '00:35', '01:03']);
  assert.deepEqual(upcoming(times, 22 * 60 + 50).map(x => x.time), ['23:01']);
  assert.deepEqual(upcoming(times, 23 * 60 + 2), []);
  assert.deepEqual(plannedTimes(['42 tl', '', '06:25–07:20']), []);
});
