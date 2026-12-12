import assert from 'node:assert/strict';
import test from 'node:test';
import type { EshotDirection } from '../../../../lib/eshotBus.ts';
import { formatDeparture, izmirSchedule } from './izmirSchedule.ts';

const today = '2026-12-12';
const tomorrow = '2026-12-13';
const monday = '2026-12-14';
function route(id: string, departures: Record<string, string[]>): EshotDirection {
  return { id, destination: 'İskele', stops: [], shape: [], departures };
}

test('today takes priority even if only the second direction serves it', () => {
  const schedule = izmirSchedule([
    route('0', { [monday]: ['07:15'], [today]: [] }),
    route('1', { [today]: ['08:00'], [tomorrow]: [] }),
  ], today);
  assert.deepEqual(schedule, { directionId: '1', date: today, options: [today, tomorrow, monday] });
});

test('calendar gaps choose the first actual service day, preserving today and empty dates as options', () => {
  const routes = [
    route('0', { '2026-12-11': ['08:00'], [monday]: ['07:15'], [today]: [], [tomorrow]: [] }),
    route('1', { [monday]: ['06:15'] }),
  ];
  assert.deepEqual(izmirSchedule(routes, today), { directionId: '0', date: monday, options: [today, tomorrow, monday] });
  assert.deepEqual(izmirSchedule(routes, monday), { directionId: '0', date: monday, options: [monday] });
});

test('an expired or empty schedule stays empty without borrowing a past day', () => {
  assert.deepEqual(izmirSchedule([route('0', { '2026-12-11': ['06:00'] })], today),
    { directionId: '0', date: today, options: [today] });
  assert.deepEqual(izmirSchedule([], today), { directionId: '', date: today, options: [today] });
});

test('a departure after midnight keeps its offset relative to the service day', () => {
  assert.equal(formatDeparture('09:20'), '09:20');
  assert.equal(formatDeparture('25:10'), '01:10 (+1 gün)');
});
