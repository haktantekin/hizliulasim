import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEshotVehicles } from './eshotLive.ts';

test('reads decimal-comma KoorX as latitude and KoorY as longitude', () => {
  const vehicles = parseEshotVehicles({
    HataVarMi: false,
    HataMesaj: '',
    HatOtobusKonumlari: [
      { OtobusId: 2045, Yon: 1, KoorY: '27,06513833', KoorX: '38,51778167' },
      { OtobusId: '2046', KoorY: 27.1, KoorX: 38.5 },
      { OtobusId: 2047, Yon: 0, KoorY: '', KoorX: 38.5 },
    ],
  });
  assert.deepEqual(vehicles, [
    { id: '2045', lat: 38.51778167, lng: 27.06513833, direction: 1 },
    { id: '2046', lat: 38.5, lng: 27.1, direction: null },
  ]);
});

test('distinguishes a confirmed empty set from failures and invalid vehicle coordinates', () => {
  assert.deepEqual(parseEshotVehicles({ HataVarMi: false, HatOtobusKonumlari: [] }), []);
  assert.throws(() => parseEshotVehicles({ HataVarMi: true, HatOtobusKonumlari: [] }));
  assert.throws(() => parseEshotVehicles({ HataVarMi: false, HatOtobusKonumlari: null }));
  assert.throws(() => parseEshotVehicles({
    HataVarMi: false,
    HatOtobusKonumlari: [{ OtobusId: 2045, Yon: 1, KoorY: 0, KoorX: 0 }],
  }));
});
