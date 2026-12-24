import { getIettDirectionLabel } from '../../lib/iett-route-variant-codes.ts';
import type { StopPageData } from './iett-page-data.ts';
import type { PassingLine, StopLineInfo } from './stop-line-info.ts';

export type StopDirection = { line: PassingLine; info: StopLineInfo };

const abbreviations = new Set(['İSKİ', 'İETT', 'İBB', 'İDO', 'AVM', 'İTÜ', 'İÜ', 'İÖO', 'İHL', 'İGTOT', 'TOKİ', 'OSB', 'TCDD', 'YHT', 'MEB', 'TEM']);

// Keep the source spelling for abbreviations, route numbers and mixed-case names.
export function stopLabel(value: string) {
  return value.trim().replace(/\p{L}+/gu, (word) => {
    if (word === 'VE' || word === 'İLE') return word.toLocaleLowerCase('tr-TR');
    if (word.length < 3 || abbreviations.has(word) || word !== word.toLocaleUpperCase('tr-TR')) return word;
    return word[0] + word.slice(1).toLocaleLowerCase('tr-TR');
  });
}

const list = new Intl.ListFormat('tr', { type: 'conjunction' });

type OverviewData = Pick<StopPageData, 'name' | 'lines'> & {
  stop: Pick<StopPageData['stop'], 'SDPICARETNO' | 'ILCEADI'>;
};

export function stopOverview(data: OverviewData, directions: ReadonlyMap<PassingLine, StopDirection[]>) {
  const { name, lines, stop } = data;
  const code = stop.SDPICARETNO;
  const place = stopLabel(name) + ' Durağı';
  const district = stopLabel(stop.ILCEADI ?? '');
  // Line shards finish in arbitrary order. Keep the directory order for repeatable titles.
  const rows = lines.flatMap(line => directions.get(line) ?? []);
  const codes = [...new Set(lines.flatMap(line => directions.get(line)?.map(row => row.line.hatKodu) ?? [line.hatKodu]))];
  const first = directions.get(lines[0])?.[0];
  const line = first?.line ?? lines[0];
  const info = first?.info;
  const previous = info?.previous;
  const next = info?.next;
  // Only generalize a section to the entire platform when all services agree.
  const shared = rows.length > 1 && previous && next && lines.every(row => directions.has(row))
    && rows.every(row => row.info.next?.code === next.code && row.info.previous?.code === previous.code);
  const terminal = stopLabel(info?.terminal ?? '');
  const multi = lines.length > 1 || rows.length > 1;
  const direction = shared ? stopLabel(next.name) + ' yönü'
    : info?.atEnd ? line.hatKodu + ' son durağı'
    : terminal ? (multi ? line.hatKodu + ' ile ' : '') + terminal + ' yönü'
    : line ? [line.hatKodu, getIettDirectionLabel(line.yon)].join(' ').trim() : district;
  const title = `${place} (${code})${direction ? ' – ' + direction : ''}`;

  const sample = codes.length > 5 ? codes.slice(0, 4).join(', ') + ' ve diğer hatlar' : list.format(codes);
  let summary: string;
  if (!line) {
    summary = `${code} kodlu durak için planlı hat bilgisi bulunmuyor.`;
  } else if (shared) {
    summary = `${sample} bu duraktan geçer.`;
  } else {
    const ordinal = info?.atEnd ? 'son' : line.sirano === 1 ? 'ilk' : `${line.sirano}.`;
    const label = terminal && !info?.atEnd ? terminal : getIettDirectionLabel(line.yon).toLocaleLowerCase('tr-TR');
    summary = `${line.hatKodu} hattının ${label} yönündeki ${ordinal} durağı.`;
    if (codes.length > 1) summary = `Bu duraktan ${codes.length} hat geçer. ` + summary;
  }
  const neighbors = [previous && 'Önceki durak ' + stopLabel(previous.name), next && 'sonraki durak ' + stopLabel(next.name)]
    .filter(Boolean).join(', ');
  const description = [`${place} (${code})${district ? ', ' + district : ''}.`, summary,
    neighbors && neighbors[0].toLocaleUpperCase('tr-TR') + neighbors.slice(1) + '.'].filter(Boolean).join(' ');

  // A platform shared by several lines can have a different opposite for each one.
  // Name only the services that actually confirm this particular return stop.
  const returns = shared ? rows : first ? [first] : [];
  const opposite = returns.find(row => row.info.opposite)?.info.opposite;
  const oppositeLines = opposite
    ? [...new Set(returns.filter(row => row.info.opposite?.code === opposite.code).map(row => row.line.hatKodu))]
    : [];
  return { title, description, summary, previous, next, opposite, oppositeLines };
}
