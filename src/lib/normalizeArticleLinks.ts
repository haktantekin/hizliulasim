import { getContentRedirect } from './contentRedirects.ts';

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
function inlineText(value: string): string {
  return value.replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#(?:160|xa0);/gi, ' ')
    .replace(/&[nm]dash;|&#(?:821[12]|x201[34]);/gi, '–')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('tr-TR');
}

// A number alone may be a bus line in “Hat”, but a count in “Aktarma”.
// Use the first row of simple WP tables only. Complex grids are ambiguous.
function countLinks(html: string): Set<number> {
  const positions = new Set<number>();
  for (const table of html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)) {
    if (/\b(?:colspan|rowspan)\s*=|<table\b/i.test(table[0].slice(6))) continue;
    const columns = new Set<number>();
    let first = true;
    for (const row of table[0].matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
      let column = 0;
      for (const cell of row[0].matchAll(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi)) {
        if (first) {
          const heading = inlineText(cell[0]).trim();
          if (/^(?:(?:toplam |yaklaşık |genel )*(?:aktarma(?: sayısı)?|aşama|adım|sıra|süre|mesafe|ücret|fiyat|tarih|saat)|(?:durak|istasyon) sayısı)(?:$|\s*[(.:])/u.test(heading)) {
            columns.add(column);
          }
        } else if (columns.has(column) && /^\s*\d[\d\s.,:+/–—−-]*$/u.test(inlineText(cell[0]))) {
          const start = table.index! + row.index! + cell.index!;
          for (const link of cell[0].matchAll(/<a\b/gi)) positions.add(start + link.index!);
        }
        column++;
      }
      first = false;
      if (!columns.size) break;
    }
  }
  return positions;
}

const unit = /^(?:[,.]\d+)?(?:\s*[-–—−]\s*\d+(?:[,.]\d+)?)?\s*\+?\s*(?:dakika|saniye|saat(?!ler)|metre|kilometre|gün(?:ü|lük|ler|\s|$)|hafta|yıl|lira|₺|(?:ring\s+)?(?:durak|durağı|istasyon|aktarma|adım|kişi)|(?:sn|dk|sa|km|m|ay|tl)(?![\p{L}\d]))/u;
const month = /^\s*(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?!\p{L})/u;

function isNonRouteNumber(before: string, after: string, code: string) {
  // Never let a new table cell or a new paragraph change a genuine route number.
  const boundary = /<\/?(?:td|th|tr|p|li|br|div|h[1-6])\b[^>]*>/i;
  const left = inlineText(before.split(boundary).pop() || '').trimEnd();
  const right = inlineText(after.split(boundary, 1)[0]);
  if (/^\s*(?:numaralı\s+)?(?:hat(?:tı)?|otobüs)(?!\p{L})/u.test(right)) return false;
  return unit.test(right)
    || month.test(right)
    || /^\s*[.:]\d{2}(?!\d)/u.test(right)
    || /^\s*[./-]\d{1,2}[./-]\d{4}(?!\d)/u.test(right)
    || (/\d[.:]$/u.test(left) && /^\d{2}$/.test(code))
    || (/\d[./-]$/u.test(left) && /^[./-]\d{4}(?!\d)/u.test(right))
    || (/^\d{4}$/.test(code) && (month.test(left.split(' ').pop() || '') || /\d[./-]\d{1,2}[./-]$/u.test(left)))
    || /(?:^|[^\p{L}])(?:no\.?|kapı numarası|adım|aşama)\s*:?$/u.test(left)
    || (!left && /^\s*[.)]\s+\p{L}/u.test(right))
    || (/^[1-4]$/.test(code) && /\S\+$/.test(left) && !/\s$/.test(before))
    || /^\s*\.\s*(?:levent|adım|aşama|çıkış|peron|kat|kapı|durak|istasyon)/u.test(right);
}

export function normalizeArticleLinks(html: string, activeLines?: ReadonlySet<string>): string {
  const counts = countLinks(html);
  return html.replace(/<a\b[^>]*\shref=(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi,
    (anchor: string, quote: string, href: string, body: string, index: number) => {
      const path = href.replace(/^https?:\/\/(?:www\.)?hizliulasim\.com(?=\/)/i, '');
      const [pathname] = path.split(/[?#]/, 1);
      const moved = getContentRedirect(pathname);
      if (moved) {
        return anchor.replace(/(\shref=)(["'])[^"']+\2/i,
          (_full, attr) => attr + quote + moved + path.slice(pathname.length) + quote);
      }
      const match = /^\/(otobus-hatlari|rayli-sistemler|saat-bilgileri)\/([a-z0-9-]+)\/?([?#].*)?$/i.exec(path);
      if (!match) return anchor;
      const [, group, code, suffix = ''] = match;
      let canonical = code;
      if (group === 'otobus-hatlari') {
        if (/^\d+$/.test(code) && inlineText(body).trim() === code
          && (counts.has(index) || isNonRouteNumber(html.slice(Math.max(0, index - 160), index),
            html.slice(index + anchor.length, index + anchor.length + 220), code))) return body;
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
