import assert from 'node:assert/strict';
import test from 'node:test';
import { extractTrainSchedules } from './trainSchedules.ts';

const slug = 'kazlicesme-sirkeci-tren-saatleri';
const lead = '<p>Hat haftanın her günü düzenli olarak çalışır. İlk tren 06.00.</p>';
const heading = '<h2 class="wp-block-heading" id="gidis">Kazlıçeşme – Sirkeci Tren Saatleri</h2>';
const table = `<figure class="wp-block-table"><table><tbody>
  <tr><th>Kalkış Saatleri</th><th>Kalkış Saatleri</th></tr>
  <tr><td data-align="left">06.00</td><td>14:20</td></tr>
  <tr><td>07.40</td><td>14.45</td></tr>
  <tr><td>—</td><td>22.40</td></tr>
</tbody></table></figure>`;
const forward = lead + heading + table + '<p>İlk tren 06.18’de varır.</p>';

test('collects both terminal directions from the tables only, in time order, retaining actual heading IDs', () => {
  const back = '<h2 id="donus-2">Sirkeci &ndash; Kazlıçeşme Tren Saatleri</h2>' + table.replace('22.40', '23.05');
  assert.deepEqual(extractTrainSchedules(slug, forward + back), [
    { id: 'gidis', label: 'Kazlıçeşme → Sirkeci', times: ['06:00', '07:40', '14:20', '14:45', '22:40'] },
    { id: 'donus-2', label: 'Sirkeci → Kazlıçeşme', times: ['06:00', '07:40', '14:20', '14:45', '23:05'] },
  ]);
});

test('skips unverified routes, dated articles, restricted services and duplicate sections', () => {
  assert.deepEqual(extractTrainSchedules('ortaklar-izmir-tren-saatleri', forward), []);
  for (const variant of [heading + table, forward + forward, forward + table, forward + '<p>Cumartesi hariç</p>',
    forward + '<p>Hafta içi farklı tarife</p>', forward + '<p>19 Aralık 2026 için</p>',
    forward.replace('çalışır', 'çalışmaz'), forward.replace('Sirkeci', 'Yenikapı')]) {
    assert.deepEqual(extractTrainSchedules(slug, variant), []);
  }
});

test('fails closed when a column or individual departure is ambiguous', () => {
  for (const variant of [forward.replace('Kalkış', 'Varış'), forward.replace('07.40', '24:00'),
    forward.replace('14.45', '14.60'), forward.replace('14.45', '14.45*'),
    forward.replace('14.45', '14.45<sup>1</sup>'), forward.replace('<td>07.40</td>', '')]) {
    assert.deepEqual(extractTrainSchedules(slug, variant), []);
  }
});
