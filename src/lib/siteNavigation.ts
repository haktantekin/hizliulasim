import { dutyPharmacyFinderUrl } from './transit/duty-pharmacies.ts';
import { cityRestaurantsPath } from './city-restaurants.ts';
import { transitFarePath } from './transit/fare-contract.ts';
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
  | 'clinic'
  | 'atm'
  | 'cargo'
  | 'wifi'
  | 'bread'
  | 'taxi'
  | 'market'
  | 'library'
  | 'cafes'
  | 'work'
  | 'fuel'
  | 'restaurants'
  | 'walking'
  | 'mail';

export type DrawerNavigationItem = {
  href: string;
  icon: DrawerIconKey;
  label: string;
};

export const drawerHome = { href: '/', icon: 'home', label: 'Ana Sayfa' } as const;
export const drawerContact = { href: '/iletisim', icon: 'mail', label: 'İletişim' } as const;

export const drawerGroups = [
  {
    id: 'lines',
    label: 'Hatlar ve Seferler',
    items: [
      { href: '/otobus-hatlari', icon: 'bus', label: 'Otobüs Hatları' },
      { href: '/minibus-hatlari', icon: 'minibus', label: 'Minibüs Hatları' },
      { href: '/rayli-sistemler', icon: 'train', label: 'Raylı Sistemler' },
      { href: '/vapur-hatlari', icon: 'ship', label: 'Vapur Hatları' },
    ],
  },
  {
    id: 'tools',
    label: 'Araçlar ve Hizmetler',
    items: [
      { href: '/yol-tarifi', icon: 'navigation', label: 'Yol Tarifi' },
      { href: transitFarePath, icon: 'calculator', label: 'Ulaşım Ücret Hesaplama' },
      { href: dutyPharmacyFinderUrl, icon: 'pharmacy', label: 'Nöbetçi Eczaneler' },
      { href: '/benzin-istasyonlari', icon: 'fuel', label: 'Benzin İstasyonları' },
      { href: '/otopark-ucretleri', icon: 'parking', label: 'Otoparklar' },
      { href: '/tuvaletler', icon: 'toilets', label: 'Yakınımdaki Tuvaletler' },
      { href: '/sarj-istasyonlari', icon: 'charging', label: 'Şarj İstasyonları' },
      { href: '/saglik-ocaklari', icon: 'clinic', label: 'Sağlık Ocakları' },
      { href: '/atmler', icon: 'atm', label: 'ATM’ler' },
      { href: '/kargo-teslimat-noktalari', icon: 'cargo', label: 'Kargo ve Teslimat Noktaları' },
      { href: '/ucretsiz-wifi-noktalari', icon: 'wifi', label: 'Ücretsiz Wi-Fi Noktaları' },
      { href: '/halk-ekmek-bufeleri', icon: 'bread', label: 'Halk Ekmek Büfeleri' },
      { href: '/taksi-duraklari', icon: 'taxi', label: 'Taksi Durakları' },
      { href: '/semt-pazarlari', icon: 'market', label: 'Semt Pazarları' },
      { href: '/yakindaki-kutuphaneler', icon: 'library', label: 'Kütüphaneler' },
      { href: '/yakindaki-kafeler', icon: 'cafes', label: 'Yakınımdaki Kafeler' },
      { href: '/calisilabilecek-mekanlar', icon: 'work', label: 'Çalışılabilecek Mekanlar' },
      { href: cityRestaurantsPath, icon: 'restaurants', label: 'Kent Lokantaları' },
      { href: '/engelsiz-erisim', icon: 'accessibility', label: 'Engelsiz Erişim' },
    ],
  },
  {
    id: 'blog',
    label: 'Blog Yazıları',
    items: [
      { href: '/ulasim-rehberi', icon: 'map', label: 'Ulaşım Rehberi' },
      { href: '/saat-bilgileri', icon: 'clock', label: 'Saat Bilgileri' },
      { href: walkingRoutesPath, icon: 'walking', label: walkingRoutesTitle },
    ],
  },
] as const satisfies readonly { id: string; label: string; items: readonly DrawerNavigationItem[] }[];

export const headerDrawerItems: readonly DrawerNavigationItem[] = [
  drawerHome,
  ...drawerGroups.flatMap<DrawerNavigationItem>(group => group.items),
  drawerContact,
];
export const bottomDrawerItems = headerDrawerItems;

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
