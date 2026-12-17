export interface TrainSchedule {
  label: string;
  times: string[];
  id: string;
}

function text(html: string) {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&[nm]dash;|&#821[12];/gi, '–').replace(/\s+/g, ' ').trim();
}

// Both columns in this WordPress layout are lists of departures. Reject the
// whole table if it changes to a departure/arrival grid or acquires footnotes.
function departureTimes(table: string) {
  if (/<(?:caption|tfoot|sup)\b|\b(?:rowspan|colspan)\s*=/i.test(table)) return [];
  const [header, ...rows] = table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
  if (!header || !rows.length) return [];
  const titles = header.match(/<th\b[^>]*>[\s\S]*?<\/th>/gi) ?? [];
  if (titles.length !== 2 || titles.some((cell) => text(cell) !== 'Kalkış Saatleri') || /<td\b/i.test(header)) return [];

  const departures = new Set<string>();
  for (const row of rows) {
    const cells = row.match(/<td\b[^>]*>[\s\S]*?<\/td>/gi) ?? [];
    if (cells.length !== titles.length || /<th\b/i.test(row)) return [];
    for (const cell of cells) {
      const value = text(cell);
      if (/^[-–—]$/.test(value)) continue;
      if (!/^(?:[01]\d|2[0-3])[.:][0-5]\d$/.test(value)) return [];
      departures.add(value.replace('.', ':'));
    }
  }
  return [...departures].sort();
}

// Pass the lead together with the rendered article. Other train posts often
// describe one e-ticket search date, so they cannot be reused as daily data.
export function extractTrainSchedules(slug: string, html: string): TrainSchedule[] {
  if (slug !== 'kazlicesme-sirkeci-tren-saatleri') return [];
  const content = text(html).toLocaleLowerCase('tr-TR');
  if (!/haftanın her günü (?:düzenli olarak )?çalışır/.test(content)) return [];
  if (/hafta (?:içi|sonu)|pazartesi|salı|çarşamba|perşembe|cuma|pazar|bayram|tatil|hariç|yalnızca|sadece|istisna|iptal|çalışmaz|sefer yok|\b20\d{2}\b/u.test(content)) return [];

  const groups: TrainSchedule[] = [];
  const headings = [...html.matchAll(/<h2\b[^>]*\sid=["']([a-z0-9-]+)["'][^>]*>([\s\S]*?)<\/h2>/gi)];
  for (const [index, heading] of headings.entries()) {
    const direction = /^(Kazlıçeşme|Sirkeci)\s*[-–—]\s*(Kazlıçeşme|Sirkeci) Tren Saatleri$/.exec(text(heading[2]));
    if (!direction || direction[1] === direction[2]) continue;
    const label = direction[1] + ' → ' + direction[2];
    const section = html.slice(heading.index! + heading[0].length, headings[index + 1]?.index);
    const tables = section.match(/<table\b[^>]*>[\s\S]*?<\/table>/gi) ?? [];
    if (tables.length !== 1 || !/^\s*(?:<figure\b[^>]*>\s*)?<table\b/i.test(section)) return [];
    const times = departureTimes(tables[0]);
    if (!times.length || groups.some((group) => group.label === label || group.id === heading[1])) return [];
    groups.push({ id: heading[1], label, times });
  }
  return groups;
}
