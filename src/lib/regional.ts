export const operators = {
  trabzon: ['Trabzon', 'Otobüs hatları, duraklar, sefer saatleri ve kart dolumu'],
  tekirdag: ['Tekirdağ', 'TEKULAŞ hatları, sefer saatleri ve duraklar'],
  sivas: ['Sivas', 'Otobüs hatları, duraklar, Kentkart, havalimanı ve tren saatleri'],
  manisa: ['Manisa', 'Merkez hatları ve ilçe sefer belgeleri'],
  kayseri: ['Kayseri', 'Hat arama, sefer değişiklikleri, Kart38 ve otoparklar'],
  bursa: ['Bursa', 'BURULAŞ duyuruları, BursaRay ve BurTram'],
};
export type Operator = keyof typeof operators;
export function isOperator(slug: string): slug is Operator {
  return Object.hasOwn(operators, slug);
}
export type Entry = { name: string; url: string; detail: string; id?: string };
export type Directory = {
  publisher: string;
  source: string;
  checked: string;
  groups: { label: string; items?: Entry[]; points?: Place[] }[];
};
export type OperatorDirection = { label: string; week: string[][]; points: Place[]; path: number[][] };
export const regions = [
  ...Object.entries(operators).map(([key, value]) => [key, ...value]),
  ['kocaeli', 'Kocaeli', 'Otobüs, tramvay, vapur, teleferik ve KOBİS'],
  ['canakkale', 'Çanakkale', 'Duraklar, Kent Kart, otobüs ve vapur seferleri'],
  ['balikesir', 'Balıkesir', 'Güzergâhlar, duraklar, Balkart ve otoparklar'],
  ['denizli', 'Denizli', 'Denizli Kart dolum noktaları'],
  ['kutahya', 'Kütahya', 'Otobüs güzergâhları ve duraklar'],
  ['antalya', 'Antalya'],
  ['mugla', 'Muğla'],
  ['mardin', 'Mardin'],
  ['erzurum', 'Erzurum'],
  ['duzce', 'Düzce'],
  ['ordu', 'Ordu'],
  ['kastamonu', 'Kastamonu'],
  ['burdur', 'Burdur'],
  ['osmaniye', 'Osmaniye'],
  ['safranbolu', 'Safranbolu'],
  ['kirklareli', 'Kırklareli'],
  ['tokat', 'Tokat'],
  ['nigde', 'Niğde'],
  ['civril', 'Çivril'],
  ['eregli', 'Ereğli'],
].map(([slug, name, detail]) => ({
  slug,
  name,
  detail: detail || 'KentKart verileriyle hat, durak ve planlı seferler',
  href: '/otobus-hatlari/' + slug,
}));

export type Period = { start: string; end: string; sharedWeekend?: boolean; daily?: boolean };
export type Place = { name: string; lat: number; lng: number; detail?: string; url?: string };
export type PathRow = { name: string; path: number[][] };
export type Section = {
  label: string;
  date: string;
  points?: Place[];
  paths?: PathRow[];
  addresses?: { name: string; detail: string }[];
};
export type Line = { slug: string; mode: string; name: string; code: string };
export const displayDate = (date: string) => date.slice(0, 10).split('-').reverse().join('.');
export function norm(s: string) {
  return s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim();
}
export const kocaeliPath = '/otobus-hatlari/kocaeli';
export function scheduleUrl(line: Line) {
  if (line.mode === 'Vapur') return 'https://kdu.kocaeli.bel.tr/';
  if (line.mode === 'Teleferik') return 'https://www.kocaeli.bel.tr/';
  const name = norm(line.name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return (
    'https://www.kocaeli.bel.tr/hatlar/' +
    encodeURIComponent(line.code) +
    '/' +
    name +
    (line.mode === 'Tramvay' ? '-tramvay' : '') +
    '-sefer-saatleri-ve-duraklari'
  );
}
