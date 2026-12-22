export function kocaeliSchedule(html: string, code: string) {
  const selected = html.match(/<option\b[^>]*selected[^>]*value="([^"]+)"/i)?.[1];
  const date = html.match(/GÜNCELLEME:\s*(\d\d\.\d\d\.\d{4})/)?.[1];
  if (selected !== code || !date) return;
  const times: string[][][] = [];
  const ids: string[][] = [];
  for (const [table] of html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)) {
    const rows = Array.from(table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), (m) =>
      Array.from(m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), (x) => x[1].replace(/<[^>]*>/g, '').trim()),
    );
    if (table.includes('Cumartesi') && table.includes('Hafta İçi')) {
      const week = [1, 2, 3].map((i) =>
        rows.flatMap((row) => (row.length === 4 ? row[i].match(/\b[0-2]\d:[0-5]\d\b/g) || [] : [])),
      );
      if (week.some((d) => d.length)) times.push(week);
    } else if (table.includes('Durak No')) {
      ids.push(rows.flatMap((r) => (r.length >= 3 && /^\d+$/.test(r[1]) ? [r[1]] : [])));
    }
  }
  if (!times.length || times.length !== ids.length || ids.some((s) => s.length < 2)) return;
  return { date, rows: ids.map((stops, i) => ({ stops, week: times[i] })) };
}
