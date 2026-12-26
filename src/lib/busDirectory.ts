import { BROKEN_DURAK_SLUGS, BROKEN_HAT_SLUGS } from '../broken-redirects.ts';
import { buildDurakSlug, slugify } from './slugify.ts';
import { repairTurkishMojibake } from './textEncoding.ts';

const brokenLines = new Set(Array.from(BROKEN_HAT_SLUGS, (code) => code.toLowerCase()));
const stopRoot = '/otobus-duraklari';
const labels: Record<string, string> = {
  '0-9': '0–9', c: 'C / Ç', g: 'G / Ğ', i: 'I / İ', o: 'O / Ö', s: 'S / Ş', u: 'U / Ü',
};

// İETT RouteDetail?hkod= and StationDetail?dkod= checked on 2026-12-26.
// Only use these records when the local catalogue lacks the corresponding code.
export const officialLineGuides = [
  {
    code: 'AND2S', name: 'Anadolu2 Depar / Sarıgazi', minutes: null,
    note: 'İETT, AND2S kodunu Anadolu2 Depar / Sarıgazi adıyla listeliyor. Hat bilgisi bölümünde normal hat ve tek biletli tarife belirtiliyor. Yolculuğunuzdan önce İETT sayfasında hareket saatlerini ve geçtiği durakları kontrol edin.',
  },
  { code: '11ÜS', name: 'Sultanbeyli – Üsküdar', minutes: 75, note: 'Ü işaretli seferler Ümraniye üzerinden geçer.' },
  {
    code: 'KM45', name: 'Marmara Üniversitesi / Küçükyalı Metro – Mimar Sinan Öğrenci Yurdu', minutes: 26,
    note: 'Hat, Mimar Sinan Öğrenci Yurdu’ndan ring yapar. A işaretli seferler yurtta son bulur. -1 işaretli seferler Marmara Üniversitesi ile Şehit Mustafa Kaymakçı A.İ.H.L. arasında çalışır.',
  },
  {
    code: '29T', name: 'Tarabyaüstü / Darüşşafaka – İstinye', minutes: 23,
    note: '29T ring olarak çalışır. İstinye’den dönerken bineceğiniz durağı İETT’nin durak sırasından kontrol edin.',
  },
  {
    code: '34T', name: 'Avcılar – Topkapı', minutes: 47,
    note: '34T için metrobüs tarifesi geçerlidir. Avcılar’dan binerken Topkapı yönünü, Topkapı’dan binerken Avcılar yönünü kontrol edin.',
  },
];

export const officialStopGuides = [
  { SDPICARETNO: '259571', SDURAKADI: 'Aydoğdu Caddesi', district: 'Sancaktepe', YKOORDINATI: 40.990388, XKOORDINATI: 29.246683 },
  { SDPICARETNO: '222531', SDURAKADI: 'Dumlupınar', district: 'Sultanbeyli', YKOORDINATI: 40.968269, XKOORDINATI: 29.255041 },
];

export function officialStopGuide(code: string) {
  return officialStopGuides.find(stop => stop.SDPICARETNO === code);
}

export function istanbulLineSlug(code: string): string | null {
  const slug = code.trim().toLowerCase();
  if (slug === '11üs') return encodeURIComponent(slug);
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
