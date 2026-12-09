import { getDocumentProxy } from 'unpdf';
import type {
  CardAmounts, FareTier, FerryFare, FixedBusFare, IstanbulkartTariff, MinibusDistanceBand, MinibusDistanceTariff,
} from '../../data/transit/istanbul-fares.ts';
import { isServiceDate } from './iso-time.ts';
import { formatIstanbulTimeInput } from './planner-time.ts';

const months = ['OCAK', 'SUBAT', 'MART', 'NISAN', 'MAYIS', 'HAZIRAN', 'TEMMUZ', 'AGUSTOS', 'EYLUL', 'EKIM', 'KASIM', 'ARALIK'];

function plain(value: string) {
  return value.toLocaleUpperCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '');
}

export function requireActiveTariff(date: string, baseline: string, checkedAt: number) {
  if (!isServiceDate(date) || date < baseline || date > formatIstanbulTimeInput(checkedAt).slice(0, 10)) {
    throw new Error(`Published tariff is outside the active date range (${date})`);
  }
}

export function extractTariffLinks(html: string, indexUrl: string) {
  const urls = new Map<string, string>();
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/giu)) {
    const label = plain(match[2].replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim());
    const kind = /^ISTANBULKART\b.*ELEKTRONIK BILET.*UCRET TARIF/u.test(label) ? 'istanbulkart'
      : /^MINIBUS (?:TASIMACILIGI )?UCRET TARIF/u.test(label) ? 'minibus' : undefined;
    if (!kind) continue;
    const target = new URL(match[1], indexUrl);
    if (target.origin !== new URL(indexUrl).origin || !/^\/media\/.+\.pdf$/iu.test(target.pathname)) continue;
    if (urls.has(kind) && urls.get(kind) !== target.href) throw new Error(`Ambiguous official ${kind} tariff link`);
    urls.set(kind, target.href);
  }
  return { istanbulkart: urls.get('istanbulkart'), minibus: urls.get('minibus') };
}

export async function readTariffPdf(bytes: Uint8Array, rowTolerance = 2.5): Promise<string[]> {
  const document = await getDocumentProxy(bytes);
  if (document.numPages < 1 || document.numPages > 48) throw new Error('Unexpected tariff page count');
  const pages: string[][] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const { items } = await page.getTextContent();
    const positioned = items.filter((item) => 'str' in item).filter((item) => item.str.trim()
      && Math.abs(item.transform[1]) < 1 && Math.abs(item.transform[2]) < 1)
      .sort((a, b) => b.transform[5] - a.transform[5]);
    const rows: Array<{ y: number; items: typeof positioned }> = [];
    for (const item of positioned) {
      const y = item.transform[5];
      const row = rows.at(-1);
      if (row && row.y - y <= rowTolerance) row.items.push(item);
      else rows.push({ y, items: [item] });
    }
    pages.push(rows.map(({ items: row }) => row.sort((a, b) => a.transform[4] - b.transform[4])
      .map(({ str }) => str.trim()).join(' ')));
    page.cleanup();
  }
  return pages.flat();
}

function effectiveDate(lines: readonly string[]): string {
  const heading = plain(lines.slice(0, 15).join(' '));
  const match = /\b(\d{1,2})(?:\s*[./-]\s*(\d{1,2})\s*[./-]\s*|\s+([A-Z]+)\s+)(20\d{2})\s+TARIHINDEN ITIBAREN/u.exec(heading);
  if (!match) throw new Error('Missing tariff effective date');
  const month = Number(match[2] ?? months.indexOf(match[3]) + 1);
  const date = `${match[4]}-${String(month).padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  if (!isServiceDate(date)) throw new Error('Invalid tariff effective date');
  return date;
}

function section(lines: readonly string[], start: RegExp, end: RegExp): string[] {
  const from = lines.findIndex((row) => start.test(plain(row)));
  const to = lines.findIndex((row, index) => index > from && end.test(plain(row)));
  if (from < 0 || to <= from) throw new Error(`Missing tariff table ${start.source}`);
  return lines.slice(from + 1, to);
}

function moneyRows(lines: readonly string[]) {
  return lines.flatMap((line) => {
    const prices = [...line.matchAll(/(?<![\d,.])\d{1,4}(?:\.\d{3})*,\d{2}(?!\d)/g)];
    if (!prices.length) return [];
    return [{
      label: line.slice(0, prices[0].index).trim(),
      amounts: prices.map(([value]) => Number(value.replace(/[,.]/g, ''))),
    }];
  });
}

function amounts(values: readonly number[] | undefined): CardAmounts {
  if (!values || values.length < 4 || !values.slice(0, 4).every((value) => value > 0 && value <= 500_000)
    || values[1] > values[0] || values[2] > values[0] || values[3] > values[0]) {
    throw new Error('Incomplete or invalid İstanbulkart tariff row');
  }
  return [values[0], values[1], values[2], values[3]];
}

function namedAmounts(lines: readonly string[], pattern: RegExp): CardAmounts {
  const rows = moneyRows(lines).filter(({ label }) => pattern.test(plain(label)));
  if (rows.length !== 1) throw new Error(`Missing or repeated tariff row ${pattern.source}`);
  return amounts(rows[0].amounts);
}

function transferAmounts(lines: readonly string[]): CardAmounts[] {
  return [1, 2, 3, 4, 5].map((n) => namedAmounts(lines, new RegExp(`^${n}\\s*\\.\\s*AKTARMA$`)));
}

function distanceTiers(lines: readonly string[], minimumRows: number, upperBound: number): FareTier[] {
  let previous = 0;
  const tiers = moneyRows(lines).flatMap(({ label, amounts: values }): FareTier[] => {
    const match = /^(\d{1,3})(?:\s*[-–—]\s*(\d{1,3})(\+)?)?(?:\s+ISTASYON)?$/u.exec(plain(label));
    if (!match) return [];
    const lower = Number(match[1]);
    const upper = Number(match[2] ?? lower);
    if (lower !== previous + 1 || upper < lower || upper > 100) throw new Error('Broken tariff distance bands');
    previous = upper;
    return [[match[3] ? 1000 : upper, amounts(values)]];
  });
  if (tiers.length < minimumRows || previous < upperBound) throw new Error('Incomplete tariff distance bands');
  return tiers;
}

function busRates(normalBus: readonly string[], airportBus: readonly string[], regionalBus: readonly string[]) {
  const fixed = new Map<string, CardAmounts>();
  const zonal = new Set<string>();
  const read = (rows: readonly string[], airport: boolean) => {
    let currentCode: string | undefined;
    let linePriced = false;
    for (const row of rows) {
      const fields = moneyRows([row])[0];
      const header = /^\**\s*([A-ZÇĞİÖŞÜ]{0,3}-?\d{1,3}(?:[A-ZÇĞİÖŞÜ]{1,3}\d{0,2})?)\s+(?!(?:Kart|Limit|Bilet)\b)(?=\p{L})/u.exec(row);
      if (header) {
        if (currentCode && !linePriced) throw new Error(`Missing bus tariff for ${currentCode}`);
        currentCode = header[1].replace('-', '');
        linePriced = false;
      }
      if (!currentCode || !fields || fields.amounts.length < (airport ? 1 : 4)) continue;
      const value = fields.amounts[0];
      if (linePriced) zonal.add(currentCode);
      else fixed.set(currentCode, amounts(airport ? [value, value, value, value] : fields.amounts));
      linePriced = true;
    }
    if (currentCode && !linePriced) throw new Error(`Missing bus tariff for ${currentCode}`);
  };
  read(normalBus, false);
  read(airportBus, true);
  for (const row of regionalBus) {
    const header = /^(\d{3}[A-Z]?)\s*(?:[-–—]\s*)?(?=\p{L})/u.exec(row);
    if (!header || moneyRows([row]).length) continue;
    zonal.add(header[1]);
    for (const match of row.matchAll(/\/\s*(\d{3}[A-Z]?)\s+(?=\p{L})/gu)) zonal.add(match[1]);
  }
  if (fixed.size < 20 || zonal.size < 8) throw new Error('Incomplete special bus tariffs');
  return { fixedBus: [...fixed].filter(([code]) => !zonal.has(code)) as FixedBusFare[], zonalBus: [...zonal] };
}

export function parseIstanbulkartTariff(lines: readonly string[], sourceUrl: string, checkedAt: string): IstanbulkartTariff {
  const standardRows = section(lines, /^\d+\.\s*IETT OTOBUSLERI/, /^\d+\.\s*IDO\b/);
  const harem = moneyRows(section(lines, /^\d+\.\s*IDO\b/, /^\d+\.\s*SEHIR ICI VAPURLARI/));
  const haremAmounts = ['YOLCU (TAM)', 'YOLCU (OGRENCI)', 'YOLCU (SOSYAL', '30+ INDIRIMLI OGRENCI']
    .map((label) => harem.find((row) => plain(row.label).startsWith(label))?.amounts[0] ?? 0);
  const sea = moneyRows(section(lines, /^\d+\.\s*SEHIR ICI VAPURLARI/, /^\d+\.\s*AKTARMA UCRETLERI/));
  const pairs = sea.flatMap(({ label, amounts: values }): FerryFare[] => {
    const stops = label.replace(/\s+Hattı$/iu, '').split(/\s*[-–—]\s*/u).map((stop) => stop.trim());
    return stops.length === 2 && stops.every(Boolean) ? [[stops[0], stops[1], amounts(values)]] : [];
  });
  if (pairs.length < 8) throw new Error('Incomplete city ferry tariff');
  const refund = /MARMARAY ISLETMECILIGINDE IADE SURESI\s+(\d{1,3})\s+DAKIKA/u.exec(plain(lines.join(' ')));
  if (!refund || Number(refund[1]) < 1) throw new Error('Missing Marmaray refund period');
  const railway = section(lines, /^\d+\.\s*TCDD/, /^\d+\.\s*HAVALIMANI OTOBUS/);
  const railwayTable = (pattern: RegExp) => {
    const from = railway.findIndex((row) => pattern.test(plain(row)));
    if (from < 0) throw new Error(`Missing railway tariff ${pattern.source}`);
    const next = railway.findIndex((row, index) => index > from && /^[A-Z]\.\s/u.test(row));
    return railway.slice(from + 1, next >= 0 ? next : railway.length);
  };
  return {
    sourceUrl, checkedAt, effectiveDate: effectiveDate(lines),
    standard: namedAmounts(standardRows, /^ILK BINIS$/),
    transfers: transferAmounts(standardRows),
    ferryPairs: [...pairs, ['Sirkeci', 'Harem', amounts(haremAmounts)]],
    ferryTransfers: transferAmounts(section(lines, /^\d+\.\s*AKTARMA UCRETLERI/, /^\d+\.\s*ADALAR/)),
    islandFerry: namedAmounts(section(lines, /^\d+\.\s*ADALAR/, /^\d+\.\s*IDO DENIZ/), /^ILK BINIS$/),
    metrobus: distanceTiers(section(lines, /^\d+\.\s*METROBUS[;:]?$/, /^\d+\.\s*TCDD/), 5, 34),
    airportMetro: distanceTiers(railwayTable(/^[A-Z]\.\s*.*GAYRETTEPE.*HAVALIMANI|^[A-Z]\.\s*.*HAVALIMANI.*GAYRETTEPE/), 4, 16),
    marmaray: distanceTiers(railwayTable(/^[A-Z]\.\s*.*MARMARAY/), 4, 42),
    t6: namedAmounts(railwayTable(/^[A-Z]\.\s*.*SIRKECI.*KAZLICESME/), /^ILK BINIS$/),
    marmarayRefundMinutes: Number(refund[1]),
    ...busRates(
      section(lines, /^\d+\.\s*NORMAL TARIFE DISI/, /^\d+\.\s*BOLGESEL OTOBUS/),
      section(lines, /^\d+\.\s*HAVALIMANI OTOBUS/, /^\d+\.\s*HAVALIMANI LUKS/),
      section(lines, /^\d+\.\s*BOLGESEL OTOBUS/, /^\d+\.\s*TURISTIK|^ELEKTRONIK BILET UCRET TARIFESI ESASLARI/),
    ),
  };
}

export function parseMinibusDistanceTariff(lines: readonly string[], sourceUrl: string, checkedAt: string): MinibusDistanceTariff {
  let previous = 0;
  const bands = moneyRows(lines).flatMap(({ label, amounts: values }): MinibusDistanceBand[] => {
    const match = /^(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*KM$/u.exec(plain(label));
    if (!match) return [];
    const max = Number(match[2]);
    if (Number(match[1]) !== previous || max <= previous || values.length !== 1 || values[0] < 1
      || values[0] > 500_000) throw new Error('Invalid minibus distance band');
    previous = max;
    return [[max * 1000, values[0]]];
  });
  if (bands.length < 3 || previous < 15) throw new Error('Incomplete minibus distance tariff');
  return { effectiveDate: effectiveDate(lines), sourceUrl, checkedAt, bands };
}
