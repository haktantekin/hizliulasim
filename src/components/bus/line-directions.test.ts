import assert from 'node:assert/strict';
import test from 'node:test';
import type { IETTDurakDetay } from '../../types/iett.ts';
import { lineDirections } from './line-directions.ts';

function stop(i: number, direction = 'D'): IETTDurakDetay {
  return {
    HATKODU: '134YK', YON: direction, SIRANO: i, YON_ADI: direction === 'D' ? 'KARTAL' : 'UĞUR MUMCU',
    DURAKKODU: String(i), DURAKADI: 'DURAK ' + i, YKOORDINATI: 41, XKOORDINATI: 29,
    DURAKTIPI: '', ILCEADI: '', ISLETMEALTBOLGE: '', ISLETMEBOLGE: '',
  };
}

test('keep ordered outbound and inbound stops separate and leave the source untouched', () => {
  const source = [stop(2), stop(1, 'G'), stop(1), stop(2, 'G')];
  const directions = lineDirections('134YK', source);
  assert.deepEqual(directions.map(d => [d.direction, d.terminal, d.stops.map(s => s.SIRANO)]),
    [['D', 'KARTAL', [1, 2]], ['G', 'UĞUR MUMCU', [1, 2]]]);
  assert.equal(source[0].SIRANO, 2);
});

test('reject mixed variants, incomplete directions and duplicate positions', () => {
  for (const stops of [[stop(1)], [stop(1), stop(3)], [stop(1), stop(2), stop(2)],
    [stop(1), { ...stop(2), HATKODU: '19V-1' }], [stop(1), { ...stop(2), YON_ADI: 'Başka' }]]) {
    assert.deepEqual(lineDirections('134YK', stops), []);
  }
});
