import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeArticleLinks } from './normalizeArticleLinks.ts';

const line = (code: string) => '<a href="/otobus-hatlari/' + code + '">' + code + '</a>';

test('removes only non-route links in time ranges, street names, door numbers and distances', () => {
  for (const [input, expected] of [
    [line('10') + '.00–' + line('22') + '.00', '10.00–22.00'],
    ['<td>' + line('5') + '–' + line('10') + ' dk</td><td>Varış</td>', '<td>5–10 dk</td><td>Varış</td>'],
    [line('4') + '. Levent, No: ' + line('1'), '4. Levent, No: 1'],
    ['<td>' + line('22') + '</td><td>Güncel seferler</td>', '<td>' + line('22') + '</td><td>Güncel seferler</td>'],
  ]) assert.equal(normalizeArticleLinks(input), expected);
});
test('keeps valid city links, outside URLs and deep links intact', () => {
  const content = '<a href="https://example.com/otobus-hatlari/10">10</a> dakika ' + line('10') + ' numaralı otobüs';
  assert.equal(normalizeArticleLinks(content), content);
  for (const code of ['1', '150', '401']) {
    const connection = 'Metrobüs + ' + line(code);
    assert.equal(normalizeArticleLinks(connection), connection);
  }
  assert.equal(normalizeArticleLinks('İETT+' + line('1')), 'İETT+1');
  const rail = '<a href="https://www.hizliulasim.com/rayli-sistemler/m2/">M2</a>';
  assert.equal(normalizeArticleLinks(rail), '<a href="/rayli-sistemler/M2">M2</a>');
  const state = '<a href="/otobus-hatlari/TM9?yon=D&amp;durak=208001">TM9</a>';
  assert.equal(normalizeArticleLinks(state), state.replace('TM9?', 'tm9?'));
});

test('uses the active directory for legacy line anchors and preserves the route text', () => {
  const active = new Set(['sm4', 'tm9']);
  const route = '<a href="/otobus-hatlari/sm4-2">SM4</a>';
  assert.equal(normalizeArticleLinks(route, active), '<a href="/otobus-hatlari/sm4">SM4</a>');
  assert.equal(normalizeArticleLinks(line('f2') + ' Tarihi Tünel', active), 'f2 Tarihi Tünel');
  assert.equal(normalizeArticleLinks(line('tm9'), active), line('tm9'));
  assert.equal(normalizeArticleLinks(line('km45'), active), 'km45');
  assert.equal(normalizeArticleLinks(line('km45'), new Set()), line('km45'));
  assert.equal(normalizeArticleLinks(line('km45'), new Set(['km45'])), line('km45'));
  const city = '<a href="/otobus-hatlari/ankara/560-4">560-4</a>';
  assert.equal(normalizeArticleLinks(city, active), city);
});
