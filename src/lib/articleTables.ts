// Older guides mix bare HTML, Gutenberg tables and header rows saved inside
// tbody. Only normalize the simple layouts used for route and timetable data.
export function normalizeArticleTables(html: string): string {
  if (!html.includes('<table')) return html;
  return html.replace(/(<figure\b[^>]*>\s*)?<table\b([^>]*)>([\s\S]*?)<\/table>/gi,
    (original, figure: string | undefined, attrs: string, body: string) => {
      if (figure && !/\bwp-block-table\b/.test(figure)) return original;
      const plain = !attrs.trim() || /^style="width:100%;border-collapse:collapse"$/.test(attrs.trim());
      if (!plain && !/\bclass="has-fixed-layout"/.test(attrs)) return original;
      if (/<table\b|\b(?:rowspan|colspan)\s*=/i.test(body)) return original;

      // Keep key/value tables and their row headings in the body.
      if (!/<thead\b/i.test(body)) {
        body = body.replace(/^(\s*)(<tbody\b[^>]*>)\s*(<tr\b[^>]*>[\s\S]*?<\/tr>)/i,
          (match, space, tbody, row) => {
            if (!/<th\b/i.test(row) || /<td\b|scope=["']row/i.test(row)) return match;
            return space + '<thead>' + row + '</thead>' + tbody;
          });
      }

      const header = body.match(/<thead>\s*<tr\b[^>]*>([\s\S]*?)<\/tr>\s*<\/thead>/i);
      if (!header) return original;
      const columns = header[1].match(/<th\b/gi)?.length ?? 0;
      if (columns > 2) {
        // A missing trailing cell should not break the row border or invent a stop.
        body = body.replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi, row =>
          !/<th\b/i.test(row) && row.match(/<td\b/gi)?.length === columns - 1
            ? row.replace(/<\/tr>$/i, '<td></td></tr>') : row);
      }
      const table = '<table' + (plain && attrs.trim() ? ' class="has-fixed-layout"' : attrs) + '>' + body + '</table>';
      return figure ? figure + table : '<figure class="wp-block-table">' + table + '</figure>';
    });
}
