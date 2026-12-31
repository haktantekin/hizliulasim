import assert from 'node:assert/strict';
import test from 'node:test';
import { initialMetroRoute, metroLinePath } from './metroRoutes.ts';
import type { MetroLine, MetroStation } from '../types/metro.ts';

test('selects and orders only the requested metro stops without mutating the cached snapshot', () => {
  const lines = [{ Id: 9, Name: 'M1A' }, { Id: 10, Name: 'M1B' }] as MetroLine[];
  const stations = [
    { LineId: 9, Order: 2, Name: 'Aksaray' },
    { LineId: 10, Order: 1, Name: 'Kirazlı' },
    { LineId: 9, Order: 1, Name: 'Yenikapı' },
  ] as MetroStation[];
  const route = initialMetroRoute('M1A', { lines, stations });
  assert.equal(route?.line.Id, 9);
  assert.deepEqual(route?.stations.map(stop => stop.Name), ['Yenikapı', 'Aksaray']);
  assert.equal(stations[0].Name, 'Aksaray');
  assert.equal(initialMetroRoute('M1A', { lines, stations: [] }), undefined);
  assert.equal(initialMetroRoute('M1A', { lines: [], stations }), undefined);
  assert.equal(metroLinePath('m1a'), '/rayli-sistemler/M1A');
});
