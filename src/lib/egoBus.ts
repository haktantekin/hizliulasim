export const ANKARA_BUS_PATH = '/otobus-hatlari/ankara';
export const EGO_TIMETABLE_URL = 'https://www.ego.gov.tr/tr/hareketsaatleri';
export const EGO_LIVE_URL = 'https://www.ego.gov.tr/tr/otobusnerede';

export const EGO_SERVICE_DAYS = ['Hafta içi', 'Cumartesi', 'Pazar'] as const;

export type EgoBusLine = { code: string; name: string };
export type EgoStop = { order: number; code: string; name: string; address: string };
export type EgoBusDetail = EgoBusLine & {
  departures: [string[], string[], string[]];
  scheduleNote: string;
  stops: EgoStop[];
};
export type EgoVehicle = { id: string; lat: number; lng: number; stopCode: string; observedAt: number };

export function isEgoLineCode(code: string): boolean {
  return /^[1-9]\d{1,3}(?:-\d{1,2})?$/.test(code);
}

export function ankaraBusLinePath(code: string) {
  return `${ANKARA_BUS_PATH}/${code}`;
}

export function egoTimetableUrl(code?: string) {
  const url = new URL(EGO_TIMETABLE_URL);
  url.searchParams.set('hat_no', code ?? '0');
  return url.toString();
}

function plainText(html: string): string {
  const entities: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  return html.replace(/<[^>]*>/g, ' ').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, key: string) => {
    if (!key.startsWith('#')) return entities[key.toLowerCase()] ?? entity;
    const point = /^#x/i.test(key) ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  }).replace(/\s+/g, ' ').trim();
}

export function parseEgoDirectory(html: string): EgoBusLine[] {
  const select = html.match(/<select\b[^>]*\bid=["']hat_liste_otobus["'][^>]*>([\s\S]*?)<\/select>/i)?.[1] ?? '';
  const lines = new Map<string, EgoBusLine>();
  for (const [, code, label] of select.matchAll(/<option\b[^>]*\bvalue=["']([^"']+)["'][^>]*>([\s\S]*?)<\/option>/gi)) {
    const name = plainText(label).replace(/^\([\d-]+\s*\)\s*-\s*/, '');
    if (!isEgoLineCode(code) || !name || /^TEST HATTI\b/i.test(name) || /(?:^|[\s-])PERSONEL SERVİSİ(?:$|[\s.-])/iu.test(name)) continue;
    lines.set(code, { code, name });
  }
  if (!lines.size) throw new Error('EGO otobüs kataloğu okunamadı.');
  return [...lines.values()].sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true }));
}

function tableRows(html: string, className: string): string[][] {
  const table = [...html.matchAll(/<table\b[^>]*\bclass=["']([^"']*)["'][^>]*>([\s\S]*?)<\/table>/gi)]
    .find(([, classes]) => classes.split(/\s+/).includes(className))?.[2] ?? '';
  return [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(([, row]) =>
    [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => cell),
  );
}

export function parseEgoDetail(html: string, code: string): EgoBusDetail {
  const metadata = new Map(tableRows(html, 'hs-kv').map(([label, , value]) => [plainText(label ?? ''), plainText(value ?? '')]));
  const name = metadata.get('Hat Adı');
  const [headers, ...rows] = tableRows(html, 'hs-table');
  if (metadata.get('Hat No') !== code || !name || !headers || rows.some((row) => row.length !== 3)
    || !EGO_SERVICE_DAYS.every((day, index) => plainText(headers[index] ?? '') === day)) {
    throw new Error(`EGO ${code} hat detay formatı doğrulanamadı.`);
  }

  const departures = (index: number) => rows.flatMap((row) =>
    row[index].split(/<br\b[^>]*>/gi).map(plainText).filter((value) => value && value !== '-'),
  );
  const [, ...stopRows] = tableRows(html, 'route-table');
  const stops = stopRows.flatMap((row): EgoStop[] => {
    const [position, stopCode, stopName, address] = row.map(plainText);
    if (!/^[1-9]\d*$/.test(position ?? '') || !/^\d{5}$/.test(stopCode ?? '') || !stopName) return [];
    return [{ order: Number(position), code: stopCode, name: stopName, address: address ?? '' }];
  }).sort((a, b) => a.order - b.order);

  return {
    code,
    name,
    departures: [departures(0), departures(1), departures(2)],
    scheduleNote: plainText(html.match(/<p\b[^>]*\bclass=["']hs-note["'][^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? ''),
    stops,
  };
}

export function parseEgoVehicles(payload: unknown, code: string): EgoVehicle[] {
  if (!payload || typeof payload !== 'object' || !('status' in payload) || payload.status !== 'TRUE'
    || !('table' in payload) || !Array.isArray(payload.table)) {
    throw new Error('EGO canlı araç yanıtı geçersiz.');
  }
  const vehicles = new Map<string, EgoVehicle>();
  for (const row of payload.table) {
    if (!row || (row.hat_kod !== code && row.hat_no !== code) || typeof row.arac_no !== 'string'
      || !/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(row.arac_no)) continue;
    const lat = Number(row.lat);
    const lng = Number(row.lng);
    if (!(lat >= 38 && lat <= 42 && lng >= 30 && lng <= 36)) continue;
    const time = typeof row.konum_tarihi === 'string'
      ? /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(row.konum_tarihi)
      : null;
    if (!time) continue;
    const observedAt = Date.parse(`${time[3]}-${time[2]}-${time[1]}T${time[4]}+03:00`);
    if (!Number.isFinite(observedAt)) continue;
    const stopCode = typeof row.durak_no === 'string' && /^\d{5}$/.test(row.durak_no) ? row.durak_no : '';
    const previous = vehicles.get(row.arac_no);
    if (!previous || observedAt > previous.observedAt) {
      vehicles.set(row.arac_no, { id: row.arac_no, lat, lng, stopCode, observedAt });
    }
  }
  return [...vehicles.values()];
}
