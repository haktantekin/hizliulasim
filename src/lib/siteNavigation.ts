import { dutyPharmacyFinderUrl } from './transit/duty-pharmacies.ts';
import { cityRestaurantsPath } from './city-restaurants.ts';
import { transitFarePath, transitFareTitle } from './transit/fare-contract.ts';
import { walkingRoutesPath, walkingRoutesTitle } from './walkingRoutes.ts';

export type DrawerIconKey =
  | 'home'
  | 'map'
  | 'clock'
  | 'bus'
  | 'minibus'
  | 'navigation'
  | 'calculator'
  | 'train'
  | 'ship'
  | 'charging'
  | 'parking'
  | 'accessibility'
  | 'toilets'
  | 'pharmacy'
  | 'restaurants'
  | 'walking'
  | 'mail';

type DrawerNavigationItem = {
  href: string;
  icon: DrawerIconKey;
  label: string;
};

const pharmacyDrawerItem = {
  href: dutyPharmacyFinderUrl,
  icon: 'pharmacy',
  label: 'Nöbetçi Eczaneler',
} as const satisfies DrawerNavigationItem;

const cityRestaurantsDrawerItem = {
  href: cityRestaurantsPath,
  icon: 'restaurants',
  label: 'Kent Lokantaları',
} as const satisfies DrawerNavigationItem;

const transitFareDrawerItem = {
  href: transitFarePath,
  icon: 'calculator',
  label: transitFareTitle,
} as const satisfies DrawerNavigationItem;

const walkingRoutesDrawerItem = {
  href: walkingRoutesPath,
  icon: 'walking',
  label: walkingRoutesTitle,
} as const satisfies DrawerNavigationItem;

export const headerDrawerItems = [
  { href: '/', icon: 'home', label: 'Ana Sayfa' },
  { href: '/ulasim-rehberi', icon: 'map', label: 'Ulaşım Rehberi' },
  { href: '/saat-bilgileri', icon: 'clock', label: 'Saat Bilgileri' },
  { href: '/otobus-hatlari', icon: 'bus', label: 'Otobüs Hatları' },
  { href: '/minibus-hatlari', icon: 'minibus', label: 'Minibüs Hatları' },
  { href: '/yol-tarifi', icon: 'navigation', label: 'Yol Tarifi' },
  transitFareDrawerItem,
  { href: '/rayli-sistemler', icon: 'train', label: 'Raylı Sistemler' },
  { href: '/vapur-hatlari', icon: 'ship', label: 'Vapur Hatları' },
  walkingRoutesDrawerItem,
  { href: '/sarj-istasyonlari', icon: 'charging', label: 'Şarj İstasyonları' },
  { href: '/otopark-ucretleri', icon: 'parking', label: 'Otopark Ücretleri' },
  { href: '/tuvaletler', icon: 'toilets', label: 'Yakınımdaki Tuvaletler' },
  pharmacyDrawerItem,
  cityRestaurantsDrawerItem,
  { href: '/engelsiz-erisim', icon: 'accessibility', label: 'Engelsiz Erişim' },
  { href: '/iletisim', icon: 'mail', label: 'İletişim' },
] as const satisfies readonly DrawerNavigationItem[];

export const bottomDrawerItems = [
  { href: '/', icon: 'home', label: 'Ana Sayfa' },
  { href: '/ulasim-rehberi', icon: 'map', label: 'Ulaşım Rehberi' },
  { href: '/saat-bilgileri', icon: 'clock', label: 'Saat Bilgileri' },
  { href: '/otobus-hatlari', icon: 'bus', label: 'Otobüs Hatları' },
  { href: '/minibus-hatlari', icon: 'minibus', label: 'Minibüs Hatları' },
  { href: '/yol-tarifi', icon: 'navigation', label: 'Yol Tarifi' },
  transitFareDrawerItem,
  { href: '/rayli-sistemler', icon: 'train', label: 'Raylı Sistemler' },
  { href: '/vapur-hatlari', icon: 'ship', label: 'Vapur Hatları' },
  walkingRoutesDrawerItem,
  { href: '/sarj-istasyonlari', icon: 'charging', label: 'Şarj İstasyonları' },
  { href: '/otopark-ucretleri', icon: 'parking', label: 'Otopark Ücretleri' },
  { href: '/tuvaletler', icon: 'toilets', label: 'Yakınımdaki Tuvaletler' },
  pharmacyDrawerItem,
  cityRestaurantsDrawerItem,
  { href: '/engelsiz-erisim', icon: 'accessibility', label: 'Engelsiz Erişim' },
  { href: '/iletisim', icon: 'mail', label: 'İletişim' },
] as const satisfies readonly DrawerNavigationItem[];

const publicDrawerLegalLinks = [
  { href: '/kunye', label: 'Hakkımızda ve Künye' },
  { href: '/gizlilik-politikasi', label: 'Gizlilik Politikası' },
  { href: '/cerez-politikasi', label: 'Çerez Politikası' },
] as const;

export function getDrawerLegalLinks(isAuthenticated: boolean) {
  return isAuthenticated
    ? [...publicDrawerLegalLinks, { href: '/hesap-silme', label: 'Hesap Silme' }]
    : publicDrawerLegalLinks;
}
