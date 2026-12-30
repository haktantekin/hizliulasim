import assert from 'node:assert/strict';
import test from 'node:test';
import { inCorridor, readVehicles } from './vehicles.ts';

const now = Date.parse('2026-12-29T12:56:00Z');
const sample = {
  kapino: 'TEST-1',
  hatkodu: '22',
  guzergahkodu: '22_G_D3033',
  yon: 'İSTİNYE DEREİÇİ',
  enlem: '41.04798',
  boylam: '29.02428',
  son_konum_zamani: '2026-12-29 15:55:54',
  yakinDurakKodu: '112062',
};

test('keeps the GPS position and trusts the local stop, even when route labels disagree', () => {
  assert.deepEqual(readVehicles([sample], now), {
    vehicles: [{
      id: 'TEST-1',
      point: [29.02428, 41.04798],
      time: now - 6_000,
      direction: 'D',
      stopCode: '112062',
    }],
    stale: 0, outside: 0,
  });
});

test('both Istanbul timestamp formats work at the 180 second boundary', () => {
  for (const stamp of ['2026-12-29 15:53:00', '29.12.2026 15:53:00']) {
    const input = [{ ...sample, son_konum_zamani: stamp }];
    assert.equal(readVehicles(input, now).vehicles[0].time, now - 180_000);
    assert.deepEqual(readVehicles(input, now + 1), { vehicles: [], stale: 1, outside: 0 });
  }
});

test('missing, invalid, rollover and future times cannot be shown as current', () => {
  for (const stamp of [null, 'oops', '31.11.2026 15:55:54', '2026-12-29 15:56:01']) {
    assert.deepEqual(readVehicles([{ ...sample, son_konum_zamani: stamp }], now),
      { vehicles: [], stale: 1, outside: 0 });
  }
});

test('direction is unknown outside the eight stop codes, even if the route suggests G', () => {
  const input = ['112051', '112061', '112071', '112081', '112052', '112062', '112072', '112082', '', '112042']
    .map((code, id) => ({ ...sample, kapino: String(id), yakinDurakKodu: code }));
  assert.deepEqual(readVehicles(input, now).vehicles.map(({ direction }) => direction),
    ['G', 'G', 'G', 'G', 'D', 'D', 'D', 'D', null, null]);
});

test('each branch of the 110 m corridor includes its own closely offset points', () => {
  // The westbound branch runs farther north than the eastbound branch here.
  const input = [
    { ...sample, kapino: 'north', boylam: '29.02742', enlem: '41.04996' },
    { ...sample, kapino: 'south', boylam: '29.02742', enlem: '41.04785' },
    { ...sample, kapino: 'outside', boylam: '29.02742', enlem: '41.0502' },
  ];
  const result = readVehicles(input, now);
  assert.deepEqual(result.vehicles.map(({ id }) => id), ['north', 'south']);
  assert.equal(result.outside, 1);
});

test('deduplicates before spatial filtering and counts only the newest record for each 22', () => {
  const moved = { ...sample, enlem: '41.061', son_konum_zamani: '2026-12-29 15:55:59' };
  const expired = { ...sample, kapino: 'TEST-2', son_konum_zamani: '29.12.2026 15:30:00' };
  for (const input of [[sample, moved], [moved, sample]]) {
    assert.deepEqual(readVehicles([...input, expired, expired, { ...expired, kapino: 'TEST-3', hatkodu: '22B' }], now),
      { vehicles: [], stale: 1, outside: 1 });
  }
});

test('malformed payloads, invalid coordinates and vehicles without a fleet identifier are ignored', () => {
  for (const input of [null, { error: 'service unavailable' }, [
    false, null, {}, { ...sample, kapino: '' }, { ...sample, enlem: null },
    { ...sample, boylam: '29.02428 garbage' }, { ...sample, enlem: '95' },
  ]]) {
    assert.deepEqual(readVehicles(input, now), { vehicles: [], stale: 0, outside: 0 });
  }
});

test('corridors follow each segment, including duplicate stops, without joining different paths', () => {
  const paths = [
    [[29, 41], [29, 41], [29.01, 41]],
    [[29.03, 41], [29.04, 41]],
  ];
  assert.equal(inCorridor([29, 41], paths, 0), true);
  assert.equal(inCorridor([29.005, 41.0005], paths), true);
  assert.equal(inCorridor([29.005, 41.002], paths), false);
  assert.equal(inCorridor([29.02, 41], paths), false);
  assert.equal(inCorridor([29.035, 41], paths), true);
  assert.equal(inCorridor([29, 41], paths, -1), false);
});
