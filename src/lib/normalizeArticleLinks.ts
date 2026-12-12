// WordPress posts can contain old links created when every matching number was
// treated as a line code. Change only internal HTML anchors, never plain text.
const movedSchedules = new Map([
  ['zonguldak-karabuk-tren-saatleri', 'zonguldak-karabuk'],
  ['istanbul-ankara-hizli-tren-saatleri', 'istanbul-ankara-tren-saatleri'],
  ['ankara-konya-hizli-tren-saatleri', 'konya-hizli-tren-saatleri'],
  ['manisa-izmir-tren-saatleri', 'manisa-izmir'],
  ['tire-izmir-tren-saatleri', 'izmir-tire'],
  ['basmane-odemis-tren-saatleri', 'basmane-odemis'],
]);
const unit = /^(?:\s*[-–—−]\s*\d+)?\s*(?:dakika|dk\b|saat|metre|kilometre|km\b|m\b|gün(?:ü|lük|ler|\s|$)|hafta|ay\b|yıl|tl\b|₺|lira)/iu;

function isNonRouteNumber(before: string, after: string, code: string) {
  // Never let a new table cell or a new paragraph change a genuine route number.
  const boundary = /<\/?(?:td|th|tr|p|li|br|div)\b[^>]*>/i;
  const left = (before.split(boundary).pop() || '').replace(/<[^>]+>/g, '').replace(/&nbsp;|&#160;/gi, ' ').trimEnd();
  const right = after.split(boundary, 1)[0].replace(/<[^>]+>/g, '').replace(/&nbsp;|&#160;/gi, ' ');
  return unit.test(right)
    || /^\s*[.:]\d{2}(?!\d)/u.test(right)
    || /(?:\bno\.?\s*:?\s*|kapı numarası\s*:?\s*)$/iu.test(left)
    || (/^[1-4]$/.test(code) && /\S\+$/.test(left) && !/\s$/.test(before))
    || /^(?:\s*\.\s*Levent|\s+(?:Temmuz|Mart|Nisan|Mayıs|Ağustos|Ekim|Kasım|Aralık)(?=\s|$))/iu.test(right);
}

export function normalizeArticleLinks(html: string, activeLines?: ReadonlySet<string>): string {
  return html.replace(/<a\b[^>]*\shref=(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi,
    (anchor: string, quote: string, href: string, body: string, index: number) => {
      const path = href.replace(/^https?:\/\/(?:www\.)?hizliulasim\.com(?=\/)/i, '');
      const match = /^\/(otobus-hatlari|rayli-sistemler|saat-bilgileri)\/([a-z0-9-]+)\/?([?#].*)?$/i.exec(path);
      if (!match) return anchor;
      const [, group, code, suffix = ''] = match;
      let canonical = code;
      if (group === 'otobus-hatlari') {
        if (/^\d+$/.test(code) && body.trim() === code
          && isNonRouteNumber(html.slice(Math.max(0, index - 160), index),
            html.slice(index + anchor.length, index + anchor.length + 220), code)) return body;
        canonical = code.toLowerCase();
        if (canonical === 'sm4-2' && body.trim().toLowerCase() === 'sm4') canonical = 'sm4';
        // A current directory can remove a stale link without erasing the route name.
        // Never infer a missing route from a failed or empty data fetch.
        if (activeLines?.size && /[0-9]/.test(canonical) && !activeLines.has(canonical)) return body;
      } else if (group === 'rayli-sistemler') {
        if (!/^(?:m|f|t|tf)\d+[ab]?$/i.test(code)) return anchor;
        canonical = code.toUpperCase();
      } else {
        canonical = movedSchedules.get(code) ?? code;
      }
      const target = '/' + group + '/' + canonical + suffix;
      return anchor.replace(/(\shref=)(["'])[^"']+\2/i, (_full, attr) => attr + quote + target + quote);
    });
}
