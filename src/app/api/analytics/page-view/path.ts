const pathPattern = /^\/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*(?:\/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)*\/?$/u;

const publicPaths = new Set([
  '/yol-tarifi',
  '/harita',
  '/gezi',
  '/kesfet',
  '/kategoriler',
  '/ulasim-durumu',
  '/ulasim-ucreti-hesaplama',
  '/nobetci-eczaneler',
  '/benzin-istasyonlari',
  '/tuvaletler',
  '/saglik-ocaklari',
  '/atmler',
  '/kargo-teslimat-noktalari',
  '/ucretsiz-wifi-noktalari',
  '/halk-ekmek-bufeleri',
  '/taksi-duraklari',
  '/semt-pazarlari',
  '/yakindaki-kutuphaneler',
  '/yakindaki-kafeler',
  '/calisilabilecek-mekanlar',
  '/sarj-istasyonlari',
  '/veri-kaynaklari',
  '/iletisim',
  '/kunye',
  '/gizlilik-politikasi',
  '/cerez-politikasi',
  '/kent-lokantalari',
  '/kent-lokantalari/istanbul',
  '/otopark-ucretleri',
  '/otopark-ucretleri/istanbul',
  '/engelsiz-erisim',
  '/engelsiz-erisim/engelsiz-mekanlar',
  '/engelsiz-erisim/engelsiz-otoparklar',
  '/engelsiz-erisim/engelsiz-rota',
]);

const publicFamilies = new Map<string, readonly [min: number, max: number]>([
  ['yuruyus-rotalari', [0, 2]],
  ['ulasim-rehberi', [0, 2]],
  ['saat-bilgileri', [0, 2]],
  ['ne-kadar-yakar', [0, 2]],
  ['otobus-hatlari', [0, 2]],
  ['minibus-hatlari', [0, 2]],
  ['rayli-sistemler', [0, 1]],
  ['otobus-duraklari', [1, 1]],
]);

export function getAnalyticsPublicPath(pathname: string | null): string | null {
  if (pathname === '/') return pathname;
  if (pathname === null || pathname.length > 240 || pathPattern.exec(pathname)?.[0] !== pathname) return null;

  const path = pathname.toLowerCase().replace(/\/$/u, '');
  if (publicPaths.has(path)) return path;

  const [prefix, ...segments] = path.slice(1).split('/');
  const depth = publicFamilies.get(prefix);
  return depth && segments.length >= depth[0] && segments.length <= depth[1] ? path : null;
}
