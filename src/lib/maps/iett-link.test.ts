import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIettMapHref } from '../iett-route-variant-codes.ts';
import { resolveLineLink, routeFileCode } from './iett-link.ts';
import { matchRoad, pickPlan, type Plan } from '../../app/harita/ortakoy/service-route.ts';

const plan: Plan = {
  lineCode: '11SA', direction: 'UĞUR MUMCU', way: 'G',
  stops: ['YENİDOĞAN', 'KEVSER SOKAK', 'BAKKAL', 'UĞUR MUMCU'].map((name, i) => ({
    name, code: i === 2 ? '222491' : String(i + 1), point: [29.2, 41 - i * 0.01],
  })),
};
const opposite: Plan = { ...plan, way: 'D', direction: 'YENİDOĞAN', stops: [...plan.stops].reverse() };
const params = (href: string) => new URL(href, 'http://localhost').searchParams;

test('the bus detail link preserves direction, boarding stop and the return address', () => {
  const link = buildIettMapHref('11SA', { direction: 'G', stopCode: '222491' });
  assert.equal(link, '/yol-tarifi?hat=11SA&yon=G&durak=222491');
  const selected = resolveLineLink(params(link), [opposite, plan])!;
  assert.equal(selected.name, 'BAKKAL');
  assert.equal(selected.href, '/otobus-hatlari/11sa?yon=G&durak=222491');
  assert.equal(selected.direction, 'UĞUR MUMCU');
  const line = pickPlan([opposite, plan], selected);
  const road = { path: plan.stops.map(s => s.point), stops: plan.stops.filter((_, i) => i !== 1) };
  const verified = matchRoad(line, road, '11SA_D_D0', true)!;
  assert.equal(verified.anchor, 2);
  assert.deepEqual(verified.stops.map(s => s.code), plan.stops.map(s => s.code));
  assert.equal(verified.roadId, '11SA_D_D0');
  assert.equal(matchRoad(line, { ...road, path: [[29, 41], [29, 40.9]] }, '11SA_D_D0', true), null);
});

test('line only, opposite directions and invalid selections', () => {
  assert.equal(resolveLineLink(params(buildIettMapHref('11SA')), [opposite, plan])?.way, 'D');
  for (const query of ['hat=11SA&yon=D', 'hat=11SA&durak=999999', 'hat=11SA&yon=X', 'hat=10']) {
    assert.equal(resolveLineLink(new URLSearchParams(query), [plan]), undefined);
  }
  for (const value of ['../11SA', '11SA.json', 'a/b', '', 'A'.repeat(17)]) assert.equal(routeFileCode(value), null);
});

test('19V-1 shares the archive but never opens a standard 19V pattern', () => {
  const pattern = 'a'.repeat(64);
  const special = { ...plan, lineCode: '19V-1', pattern };
  const query = params(buildIettMapHref('19V-1', { patternId: pattern, direction: 'G' }));
  assert.equal(routeFileCode('19V-1'), '19V');
  const candidate = { ...plan, lineCode: '19V', pattern };
  assert.equal(resolveLineLink(query, [candidate]), undefined);
  assert.equal(resolveLineLink(query, [candidate, special])?.pattern, pattern);
  query.set('varyant', 'b'.repeat(64));
  assert.equal(resolveLineLink(query, [special]), undefined);
});
