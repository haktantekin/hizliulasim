import { unstable_cache } from 'next/cache';
import { fallbackIstanbulkartTariff, fallbackMinibusDistanceTariff, minibusTariff, officialFareIndex } from '@/data/transit/istanbul-fares';
import { minibusFarePostFields, parseMinibusFareTariffHtml } from '@/lib/minibusFare';
import { extractTariffLinks, parseIstanbulkartTariff, parseMinibusDistanceTariff, readTariffPdf, requireActiveTariff } from '@/lib/transit/official-fare-tables';
import { fetchMinibusFareTariff } from '@/services/minibus';

const refreshSeconds = 60 * 60;
const maxDocumentBytes = 8 * 1024 * 1024;
const officialOrigin = new URL(officialFareIndex).origin;

async function downloadOfficial(url: string, maxBytes: number, signal: AbortSignal) {
  const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal });
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
    throw new Error(`Official tariff request failed (${response.status})`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('Official tariff exceeded the download limit');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

async function officialRows(kind: 'istanbulkart' | 'minibus', tolerance: number) {
  const signal = AbortSignal.timeout(8500);
  const index = await downloadOfficial(officialFareIndex, 512 * 1024, signal);
  const url = extractTariffLinks(index.toString('utf8'), officialFareIndex)[kind];
  if (!url || new URL(url).origin !== officialOrigin) throw new Error(`Official ${kind} PDF link unavailable`);
  const pdf = await downloadOfficial(url, maxDocumentBytes, signal);
  if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Unexpected tariff document format');
  const rows = await readTariffPdf(new Uint8Array(pdf), tolerance);
  return { rows, url, checkedAt: new Date() };
}

const cachedIstanbulkart = unstable_cache(async () => {
  const { rows, url, checkedAt } = await officialRows('istanbulkart', 2.5);
  const table = parseIstanbulkartTariff(rows, url, checkedAt.toISOString());
  requireActiveTariff(table.effectiveDate, fallbackIstanbulkartTariff.effectiveDate, checkedAt.getTime());
  return table;
}, ['official-istanbulkart-tariff-v2'], { revalidate: refreshSeconds });

const cachedMinibus = unstable_cache(async () => {
  const { rows, url, checkedAt } = await officialRows('minibus', 8);
  const table = parseMinibusDistanceTariff(rows, url, checkedAt.toISOString());
  requireActiveTariff(table.effectiveDate, fallbackMinibusDistanceTariff.effectiveDate, checkedAt.getTime());
  return table;
}, ['official-minibus-distance-tariff-v1'], { revalidate: refreshSeconds });

const cachedMinibusLine = unstable_cache(async (code: string, effectiveDate: string) => {
  const signal = AbortSignal.timeout(6500);
  const initial = await fetch(minibusTariff, { cache: 'no-store', redirect: 'error', signal });
  if (!initial.ok) throw new Error('Official minibus form is unavailable');
  const fields = minibusFarePostFields(await initial.text(), code);
  if (!fields) return null;
  const cookies = initial.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');
  const response = await fetch(minibusTariff, {
    method: 'POST', body: fields, redirect: 'error', cache: 'no-store', signal,
    headers: cookies ? { Cookie: cookies } : undefined,
  });
  if (!response.ok) throw new Error('Official minibus line tariff is unavailable');
  const tariff = parseMinibusFareTariffHtml(await response.text(), fields.get('UcretSelect') ?? code);
  if (!tariff.effectiveDate) throw new Error('Official minibus line tariff date is missing');
  requireActiveTariff(tariff.effectiveDate, effectiveDate, Date.now());
  return { ...tariff, verifiedAt: new Date().toISOString() };
}, ['official-minibus-line-v1'], { revalidate: refreshSeconds });

export async function getIstanbulkartTariff() {
  try {
    return { table: await cachedIstanbulkart(), fallback: false };
  } catch (error) {
    console.warn('Official İstanbulkart tariff unavailable', error);
    return { table: fallbackIstanbulkartTariff, fallback: true };
  }
}

export async function getMinibusDistanceTariff() {
  try {
    return { table: await cachedMinibus(), fallback: false };
  } catch (error) {
    console.warn('Official minibus distance tariff unavailable', error);
    return { table: fallbackMinibusDistanceTariff, fallback: true };
  }
}

export async function getMinibusLineFare(line: string, effectiveDate: string) {
  if (!/^[\p{L}\d-]{1,18}$/u.test(line)) return null;
  try {
    const tariff = await cachedMinibusLine(line, effectiveDate);
    if (tariff) return tariff;
  } catch (error) {
    console.warn('Official minibus line tariff unavailable', { line, error });
  }
  const local = await fetchMinibusFareTariff(line);
  return local?.effectiveDate && local.effectiveDate >= effectiveDate ? local : null;
}
