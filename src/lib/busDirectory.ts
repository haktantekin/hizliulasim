import { BROKEN_DURAK_SLUGS, BROKEN_HAT_SLUGS } from '../broken-redirects.ts';
import { buildDurakSlug, slugify } from './slugify.ts';
import { repairTurkishMojibake } from './textEncoding.ts';

const brokenLines = new Set(Array.from(BROKEN_HAT_SLUGS, (code) => code.toLowerCase()));
const stopRoot = '/otobus-duraklari';
const labels: Record<string, string> = {
  '0-9': '0–9', c: 'C / Ç', g: 'G / Ğ', i: 'I / İ', o: 'O / Ö', s: 'S / Ş', u: 'U / Ü',
};

export function istanbulLineSlug(code: string): string | null {
  const slug = code.trim().toLowerCase();
  if (!/^(?=.{1,32}$)(?=.*[0-9])[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || brokenLines.has(slug)) return null;
  return slug;
}

export type StopGroup = {
  key: string;
  label: string;
  href: string;
  stops: { name: string; code: string; href: string }[];
};

export function legacyStopName(slug: string): string | null {
  const value = slug.normalize('NFC');
  if (!/^(?=.{2,160}$)[a-zçğıöşü\d]+(?:-[a-zçğıöşü\d]+)*$/iu.test(value)
    || /^\d+$|-[0-9]{6,12}$/.test(value)) return null;
  return slugify(value);
}

export function legacyStopSearchPath(name: string): string {
  return stopRoot + '?' + new URLSearchParams({ q: name });
}

export function legacyStopDestination(name: string, code: string | null, groups: readonly StopGroup[]): string | null {
  // A short trailing number may be part of an old name, or an actual stop code.
  if (code && groups.some(({ stops }) => stops.some((stop) => stop.code === code))) return null;
  const matches = groups.flatMap(({ stops }) => stops.filter((stop) => slugify(stop.name.normalize('NFC')) === name));
  if (matches.length === 1) return matches[0].href;
  return matches.length > 1 ? legacyStopSearchPath(name) : null;
}

export function groupIstanbulStops(stops: readonly { SDPICARETNO: string; SDURAKADI: string }[]): StopGroup[] {
  const groups = new Map<string, StopGroup>();
  const seen = new Set<string>();
  for (const { SDPICARETNO: code, SDURAKADI } of stops) {
    if (!/^[0-9]{1,12}$/.test(code) || seen.has(code)) continue;
    const name = repairTurkishMojibake(SDURAKADI).trim();
    const initial = slugify(name)[0];
    const slug = buildDurakSlug(name, code);
    if (!initial || BROKEN_DURAK_SLUGS.has(slug)) continue;
    seen.add(code);
    const key = /[0-9]/.test(initial) ? '0-9' : initial;
    let group = groups.get(key);
    if (!group) {
      group = { key, label: labels[key] ?? key.toUpperCase(), href: stopRoot + '/harf/' + key, stops: [] };
      groups.set(key, group);
    }
    group.stops.push({ name, code, href: stopRoot + '/' + slug });
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}
