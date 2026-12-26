import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeArticleLinks } from './normalizeArticleLinks.ts';

const line = (code: string) => '<a href="/otobus-hatlari/' + code + '">' + code + '</a>';

test('keeps route columns and unwraps only count cells using their own table headers', () => {
  const prefix = '<table><thead><tr><th>Hat</th><th><strong>Aktarma</strong></th><th>Süre (dk)</th></tr></thead><tbody>';
  const row = '<tr><td>' + line('12') + '</td><td>' + line('1') + '&ndash;' + line('2') + '</td><td>' + line('45') + '</td></tr>';
  const end = '<tr><td>' + line('75') + '</td><td>' + line('12') + ' hattına geçin</td><td>45</td></tr></tbody></table>';
  const next = '<table><tr><td>Aşama</td><td>Hat</td></tr><tr><td>' + line('1') + '</td><td>' + line('2') + '</td></tr></table>';
  const input = prefix + row + end + next;
  const expected = prefix + '<tr><td>' + line('12') + '</td><td>1&ndash;2</td><td>45</td></tr>' + end
    + next.replace(line('1'), '1');
  assert.equal(normalizeArticleLinks(input), expected);
  assert.equal(normalizeArticleLinks(expected), expected);
});

test('does not infer columns in merged tables or strip links on unrelated sites', () => {
  const table = '<table><tr><th colspan="2">Aktarma</th></tr><tr><td>' + line('2') + '</td></tr></table>';
  const outside = '<table><tr><th>Süre</th></tr><tr><td><a href="https://example.com/otobus-hatlari/10">10</a></td></tr></table>';
  assert.equal(normalizeArticleLinks(table + outside), table + outside);
});

test('dates, steps, measurements, ranges and counts are not bus lines', () => {
  for (const value of ['10 Eylül 2026', '4 Şubat 2026', '2 OCAK', '5 Haziran', '1. Çıkış',
    '1) Perona geçin', 'Adım 2', '13 ring durağı', '15 istasyonla', '16 istasyonlu',
    '13 durak', '55 saniyelik', '2 aktarma', '45–90+ dk', '90–120+ dk', '2,5 km',
    '30 sn.', '10&nbsp;dk.', '45 TL', '1.02.2026', '4. Levent']) {
    const linked = value.replace(/\d+/g, line);
    assert.equal(normalizeArticleLinks(linked), value, value);
  }
  assert.equal(normalizeArticleLinks('<a href="/otobus-hatlari/4"><strong>4</strong></a> Şubat'), '<strong>4</strong> Şubat');
  for (const value of ['12 ve 12A', '1 numaralı otobüs', '76 hattı', '12 saatleri']) {
    const linked = value.replace(/^\w+/, line);
    assert.equal(normalizeArticleLinks(linked), linked);
  }
  assert.equal(normalizeArticleLinks(line('14DK')), '<a href="/otobus-hatlari/14dk">14DK</a>');
});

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

test('repoints known guide links without touching other sites, markup, filters or anchors', () => {
  const html = '<a href="https://www.hizliulasim.com/ulasim-rehberi/nasil-giderim/cevahir-avm/?x=1&amp;y=2#metro"><b>AVM</b></a>'
    + '<a href="/okullar?page=2">Okullar</a><a href="https://example.org/okullar">Diğer</a>';
  const expected = '<a href="/ulasim-rehberi/avmler/cevahir-avm?x=1&amp;y=2#metro"><b>AVM</b></a>'
    + '<a href="/ulasim-rehberi/okullar?page=2">Okullar</a><a href="https://example.org/okullar">Diğer</a>';
  assert.equal(normalizeArticleLinks(html), expected);
  assert.equal(normalizeArticleLinks(expected), expected);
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
