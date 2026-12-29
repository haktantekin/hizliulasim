import assert from 'node:assert/strict';
import test from 'node:test';
import { buildArticleContent } from './articleToc.ts';

const head = '<tr><th>Hat</th><th>Durak</th><th>Yön</th></tr>';
const cells = '<td><a href="/otobus-hatlari/98a">98A</a></td><td>İncirli</td>';
const body = '<tbody><tr>' + cells + '<td>Bakırköy</td></tr></tbody>';
const table = '<table><thead>' + head + '</thead>' + body + '</table>';
const wrap = (s: string) => '<figure class="wp-block-table">' + s + '</figure>';

function render(input: string) {
  const { html } = buildArticleContent(input);
  assert.equal(buildArticleContent(html).html, html);
  return html;
}

test('a bare route table gets one scroll container and keeps its links and surrounding text', () => {
  assert.equal(render('A' + table + 'B' + wrap(table)), 'A' + wrap(table) + 'B' + wrap(table));
  assert.equal(render(wrap(table.replace('<table>', '<table class="has-fixed-layout">'))),
    wrap(table.replace('<table>', '<table class="has-fixed-layout">')));
});

test('service tables with the old width-only style get the standard layout', () => {
  const styled = table.replace('<table>', '<table style="width:100%;border-collapse:collapse">');
  assert.equal(render(styled), wrap(table.replace('<table>', '<table class="has-fixed-layout">')));
});

test('legacy train schedule column labels move to thead without changing row order', () => {
  const legacy = '<table class="has-fixed-layout"><tbody>\n' + head + body.slice(7) + '</table>';
  assert.equal(render(wrap(legacy)), wrap(table.replace('<table>', '<table class="has-fixed-layout">')));
});

test('row labels, custom styles and merged cells are not reinterpreted', () => {
  for (const input of [
    wrap('<table><tbody><tr><th scope="row">Mesafe</th><td>2 km</td></tr></tbody></table>'),
    table.replace('<table>', '<table class="calendar">'),
    table.replace('<table>', '<table style="width:70%">'),
    table.replace('<th>', '<th colspan="2">'),
    '<figure class="chart">' + table + '</figure>',
  ]) assert.equal(render(input), input);
});

test('a short route row can display an empty last cell without inventing a value', () => {
  const short = table.replace('<td>Bakırköy</td>', '');
  assert.equal(render(short), wrap(table.replace('<td>Bakırköy</td>', '<td></td>')));
});
