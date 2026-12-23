import { fold, key, type Context, type Line, type Direction, type Answer } from './types.ts';
import { regions } from '../regional.ts';
export const cities: Record<string, string> = {
  ...Object.fromEntries(regions.map((r) => [r.slug, r.name])),
  istanbul: 'İstanbul',
  ankara: 'Ankara',
  izmir: 'İzmir',
  eskisehir: 'Eskişehir',
  adana: 'Adana',
  konya: 'Konya',
  gaziantep: 'Gaziantep',
  yalova: 'Yalova',
  afyonkarahisar: 'Afyonkarahisar',
};
const fillers =
  /^(bir|bana|ben|peki|icin|lutfen|acaba|var|yok|hangi.*|ner.*|nasil|git.*|gid.*|gel.*|gec.*|aras.*|ulas.*|kadar|goster.*|kalk.*|sefer.*|saat.*|gun.*|ilk|son|hat|hatt.*|otobus.*|iett|ego|eshot|minibus.*|dolmus.*|vapur.*|feribot.*|durag.*|durak.*|rota.*|yol|tarif.*|kac.*|hafta.*|ici|sonu|bugun|yarin|pazar.*|cum.*|sali|carsamba|persembe|guzergah.*|marmaray.*|istasyon.*|iskele.*|metro|metroyla|yon.*|sabah|aksam|dan|den|tan|ten|sadece|canli|varis.*|zaman|dakika.*|gece|dogru|toplu|tasima.*|numara.*|yazar|misin|donus.*|bak|liste.*|ugrar|biner.*|calis.*)$/;
export function matches(name: string, term: string) {
  const n = ' ' + fold(name) + ' ';
  if (n.includes(' ' + term + ' ')) return true;
  return [
    'ndan',
    'nden',
    'dan',
    'den',
    'tan',
    'ten',
    'ya',
    'ye',
    'na',
    'ne',
    'da',
    'de',
    'ta',
    'te',
    'a',
    'e',
    'i',
    'u',
  ].some((end) => {
    const stem = term.slice(0, -end.length);
    return (
      stem.length >= 3 &&
      term.endsWith(end) &&
      (n.includes(' ' + stem + ' ') || (stem.endsWith('g') && n.includes(' ' + stem.slice(0, -1) + 'k ')))
    );
  });
}
export function parse(input: string, prev: Context) {
  const x = fold(
    input
      .replace(/\b([a-zA-Z]{1,2}|[a-zA-Z]*\d+[a-zA-Z]*)-([a-zA-Z0-9]+)\b/g, '$1$2')
      .replace(/\b([a-zA-Z])\.(\p{L}{2,})/gu, '$1$2'),
  ).replace(/\b(\d+) ([a-z])\b/g, (_, a, b) => (['a', 'e'].includes(b) ? a : a + b));
  const words = x.split(' ');
  const explicit =
    words.find((w) => Object.hasOwn(cities, w)) ||
    (words.includes('ego')
      ? 'ankara'
      : words.includes('eshot')
        ? 'izmir'
        : words.includes('iett') || /marmaray|kadikoy|besiktas|uskudar/.test(x)
          ? 'istanbul'
          : undefined);
  const city = explicit || prev.city;
  const stop = words.find((w) => /^\d{6,12}$/.test(w));
  const code =
    words.find((t) => /^(?:[a-z]+\d+[a-z0-9]*|\d+[a-z][a-z0-9]*|sry)$/.test(t)) ||
    words.find((t) => /^\d{1,5}$/.test(t) && !/:\d\d/.test(input));
  const terms = words.filter(
    (t) => t !== code && t !== explicit && t !== stop && t.length > 2 && !fillers.test(t),
  );
  const day = /cumartesi/.test(x)
    ? 'I'
    : /pazartesi|hafta ?ici|sali|carsamba|persembe|cuma/.test(x)
      ? 'C'
      : /pazar/.test(x)
        ? 'P'
        : /hafta ?sonu/.test(x)
          ? 'IP'
          : /yarin/.test(x)
            ? 'tomorrow'
            : /bugun/.test(x)
              ? 'today'
              : undefined;
  const follow =
    !code &&
    !stop &&
    !!prev.code &&
    (!explicit || city === prev.city) &&
    ((!terms.length &&
      /peki|saat|sefer|guzergah|durak|kalk|yon|ilk|son|hafta|pazar|cumartesi|bugun|yarin|varis|gelir/.test(x)) ||
      !!prev.places?.some((n) => terms.length && terms.every((t) => matches(n, t))));
  const mode = /minibus|dolmus/.test(x) ? 'mini' : follow ? prev.mode || 'bus' : 'bus';
  const when = /\bilk\b/.test(x)
    ? 'first'
    : /\bson\b/.test(x)
      ? 'last'
      : /saatleri|tarife/.test(x)
        ? 'both'
        : follow
          ? prev.when
          : undefined;
  const current: Context = {
    city,
    code: code || (follow ? prev.code : undefined),
    mode,
    day: day || (follow ? prev.day : undefined),
    when,
  };
  return { x, words, terms, stop, city, current, explicit, mode, follow };
}
export function filterLines(lines: Line[], code: string | undefined, terms: string[]) {
  const direct = code || (terms.length === 1 && terms[0]);
  const byCode = direct
    ? lines.filter((l) => key(l.code) === key(direct) || (!l.code && fold(l.name).split(' ')[0] === key(direct)))
    : [];
  if (!code && byCode.length) return byCode;
  const candidates = code ? byCode : lines;
  const exact = candidates.filter((l) => terms.every((t) => matches(l.name, t)));
  return code && !exact.length ? candidates : exact;
}
function format(t: string) {
  const hour = Number(t.split(':')[0]);
  return String(hour % 24).padStart(2, '0') + t.slice(t.indexOf(':')) + (hour >= 24 ? ' (ertesi gün)' : '');
}
function availableTime(raw: string) {
  const match = raw.trim().match(/^(\d{1,2}:[0-5]\d)(?::\d\d)?(\s.*|\*+)?$/);
  if (!match) return [];
  const note = match[2]?.trim();
  if (note && /\b(servis disi|ariza(?:li)?|iptal)\b/.test(fold(note))) return [];
  return [match[1] + (note && note !== '-' ? ' ' + note : '')];
}
function dayKey(s: string) {
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return 'PCCCCCI'[new Date(s + 'T12:00:00+03:00').getUTCDay()];
  const n = fold(s);
  return /cumartesi|saturday/.test(n)
    ? 'I'
    : /hafta ici|weekday|pazartesi|sali|carsamba|persembe|cuma/.test(n)
      ? 'C'
      : /pazar|sunday/.test(n)
        ? 'P'
        : /hafta sonu/.test(n)
          ? 'IP'
          : '';
}
export function summarize(line: Line, dirs: Direction[], q: ReturnType<typeof parse>, now = Date.now()): Answer {
  const { city, day, when } = q.current;
  const heading = cities[city] + ' · ' + [line.code, line.name].filter(Boolean).join(' · ') + '\n';
  const links = [{ label: 'Hat ayrıntıları', href: line.href }];
  const stops = dirs.filter((d) => d.stops.length);
  const askStops = /durak|gec|guzergah|ugrar/.test(q.x) && !/sefer|saat|kalk/.test(q.x);
  if (askStops) {
    const hit = [
      ...new Set(
        stops.flatMap((d) => d.stops).filter((n) => q.terms.length && q.terms.every((t) => matches(n, t))),
      ),
    ];
    const all = stops.map((d) => d.name + '\n' + d.stops.join(' → ')).join('\n\n');
    return {
      outcome: !all || (q.terms.length && !hit.length) ? 'empty' : 'ok',
      text:
        heading +
        (hit.length
          ? 'Eşleşen duraklar · ' + hit.join(', ')
          : !all
            ? 'Bu kaynakta durak listesi yok.'
            : q.terms.length
              ? 'Bu adla kesin bir durak eşleşmesi bulamadım.'
              : 'Güzergâhtaki durakları aşağıda görebilirsin.'),
      more: all || undefined,
      links,
    };
  }
  const date = new Date(now + 10800000 + (day === 'tomorrow' ? 86400000 : 0)).toISOString().slice(0, 10);
  const desired = day === 'today' || day === 'tomorrow' ? dayKey(date) : day;
  const matchDirs = dirs.filter((d) => q.terms.length && q.terms.every((t) => matches(d.name, t)));
  const chosen = matchDirs.length && /yon|dogru/.test(q.x) ? matchDirs : dirs;
  const lines: string[] = [],
    all: string[] = [];
  for (const dir of chosen) {
    for (const [name, raw] of Object.entries(dir.days)) {
      const dated = /^\d{4}-\d\d-\d\d$/.test(name);
      if (dated && (name < date || ((day === 'today' || day === 'tomorrow') && name !== date))) continue;
      if (desired && ![...dayKey(name)].some((k) => desired.includes(k))) continue;
      const sorted = [...new Set(raw.flatMap(availableTime))].sort((a, b) =>
        a.localeCompare(b, 'tr', { numeric: true }),
      );
      if (!sorted.length) continue;
      const label = dir.name + ' · ' + (dated ? name.split('-').reverse().join('.') : name);
      const first = format(sorted[0]),
        last = format(sorted.at(-1)!);
      lines.push(
        label +
          '\n' +
          (when === 'last'
            ? 'Son ' + last
            : when === 'first'
              ? 'İlk ' + first
              : sorted.length === 1
                ? first
                : 'İlk ' + first + ' · Son ' + last),
      );
      all.push(label + '\n' + sorted.map(format).join('  '));
    }
  }
  return {
    outcome: lines.length ? 'ok' : 'empty',
    text:
      heading +
      (lines.length
        ? 'Planlı kalkışlar\n\n' + lines.slice(0, 6).join('\n\n')
        : 'Bu seçim için doğrulanmış saat bulamadım. Hat ayrıntılarını kontrol et.'),
    more: all.length ? all.join('\n\n') : undefined,
    links,
  };
}
