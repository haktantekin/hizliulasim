import test from 'node:test';
import assert from 'node:assert/strict';
import type { IETTDurakDetay } from '../../types/iett.ts';
import { createLineMatcher } from './line-alternatives.ts';

function sequence(ids: string, code = '134YK') {
  return ids.split(' ').map((DURAKKODU, i) => ({
    DURAKKODU, DURAKADI: 'ORTAK AD', YON: 'D', HATKODU: code, SIRANO: i + 1,
  } as IETTDurakDetay));
}

const route = (stops: string, code = '17S', direction = 'G') => ({ code, direction, stops, terminal: 'BOSTANCI' });

test('same platform IDs in the same order are required regardless of the route direction letter', () => {
  const matches = createLineMatcher({ version: 's', routes: [
    route('1 2 3 4 5', '134YK'), route('4 3 2 1'), route('6 2 99 4'), route('7 2 3 4 8'), route('3 4', '16U'),
  ] });
  assert.deepEqual(matches('s', sequence('1 2 3 4 5')), [
    { code: '17S', terminal: 'BOSTANCI', direction: 'G', from: 1, to: 3 },
    { code: '16U', terminal: 'BOSTANCI', direction: 'G', from: 2, to: 3 },
  ]);
});

test('a gap or detour splits the common section, and a repeated loop is not double-counted', () => {
  const matches = createLineMatcher({ version: 's', routes: [route('1 2 9 3 4 1 2')] });
  assert.deepEqual(matches('s', sequence('1 2 3 4')).map(row => [row.from, row.to]), [[0, 1], [2, 3]]);
});

test('rejects stale, unordered and mixed-direction stop lists', () => {
  const matches = createLineMatcher({ version: 's', routes: [route('1 2 3 4')] });
  assert.deepEqual(matches('old', sequence('1 2 3')), []);
  assert.deepEqual(matches(null, sequence('1 2 3')), []);
  const [a, b, c] = sequence('1 2 3');
  assert.deepEqual(matches('s', [a, b, { ...c, SIRANO: 2 }]), []);
  assert.deepEqual(matches('s', [a, b, { ...c, YON: 'G' }]), []);
  assert.deepEqual(matches('s', [a, b, { ...c, HATKODU: '17S' }]), []);
  assert.deepEqual(matches('s', [a, b, { ...c, DURAKKODU: '' }]), []);
});

test('134YK Kartal-bound buses and 17S have a verified 19-stop common section in the November package', async t => {
  const { default: catalog } = await import('../../data/iett-line-index.snapshot.json', { with: { type: 'json' } });
  if (catalog.version !== '20261113T075921Z_e5cc3c8b1dedbf83') return t.skip('Feed has changed');
  const source = catalog.routes.find(r => r.code === '134YK' && r.direction === 'D')!;
  const stops = sequence(source.stops);
  const match = createLineMatcher(catalog)(catalog.version, stops).find(r => r.code === '17S')!;
  assert.equal(match.to - match.from, 18);
  assert.equal(stops[match.from].DURAKKODU, '227761');
  assert.equal(stops[match.to].DURAKKODU, '292431');
});
