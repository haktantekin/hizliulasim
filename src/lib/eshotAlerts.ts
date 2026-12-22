export type EshotAlert = { code: string; title: string; start: string; end: string };

function fields(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === ';' || c === '\n')) {
      row.push(value.trim());
      value = '';
      if (c === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else value += c;
  }
  if (quoted) throw Error('Eksik CSV');
  return rows;
}
export function parseEshotAlerts(csv: string): EshotAlert[] {
  const [header, ...rows] = fields(csv.replace(/^\uFEFF/, '') + '\n');
  if (header?.join(';') !== 'HAT_NO;BASLIK;BASLAMA_TARIHI;BITIS_TARIHI')
    throw Error('Beklenmeyen ESHOT sütunları');
  const time = (v: string) => v.replace(' ', 'T') + '+03:00';
  const alerts = rows
    .filter((r) => r.length === 4)
    .map(([code, title, start, end]) => ({ code, title, start: time(start), end: time(end) }))
    .filter((r) => /^\d{1,4}$/.test(r.code) && r.title && Date.parse(r.start) < Date.parse(r.end));
  if (rows.length && !alerts.length) throw Error('Uyumsuz duyuru verisi');
  return alerts;
}
export function activeEshotAlerts(items: EshotAlert[], now: number) {
  return items.filter((a) => Date.parse(a.start) <= now && now < Date.parse(a.end));
}
