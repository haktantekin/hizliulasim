import { cityRestaurantsPath } from './city-restaurants.ts';
import { transitFarePath, transitFareTitle } from './transit/fare-contract.ts';

export type HomeActionIconKey = 'guide' | 'bus' | 'minibus' | 'ship' | 'train' | 'parking' | 'charging' | 'restaurants' | 'navigation' | 'calculator' | 'status' | 'toilets' | 'pharmacy' | 'clinic' | 'atm' | 'cargo' | 'wifi' | 'bread' | 'taxi' | 'market' | 'mail' | 'fuel' | 'accessiblePlace' | 'accessibleParking' | 'accessibility';

export type HomeActionItem = {
  href: string;
  icon: HomeActionIconKey;
  label: string;
};

export const homePharmacySectionId = 'yakindaki-eczaneler';

export const homeGuideItems = [
  {
    href: '/ulasim-rehberi',
    icon: 'guide',
    label: 'Ulaşım Rehberi',
  },
  {
    href: '/yol-tarifi',
    icon: 'navigation',
    label: 'Yol Tarifi',
  },
  {
    href: '/otobus-hatlari',
    icon: 'bus',
    label: 'Otobüs Hatları',
  },
  {
    href: '/minibus-hatlari',
    icon: 'minibus',
    label: 'Minibüs Hatları',
  },
  {
    href: '/vapur-hatlari',
    icon: 'ship',
    label: 'Vapur Hatları',
  },
  {
    href: '/rayli-sistemler',
    icon: 'train',
    label: 'Raylı Sistemler',
  },
  {
    href: transitFarePath,
    icon: 'calculator',
    label: transitFareTitle,
  },
] as const satisfies readonly HomeActionItem[];

export const homeServiceItems = [
  {
    href: '/ulasim-durumu',
    icon: 'status',
    label: 'İstanbul Ulaşım Durumu',
  },
  {
    href: '/sarj-istasyonlari',
    icon: 'charging',
    label: 'Şarj İstasyonları',
  },
  {
    href: '/benzin-istasyonlari',
    icon: 'fuel',
    label: 'Benzin İstasyonları',
  },
  {
    href: '/otopark-ucretleri',
    icon: 'parking',
    label: 'Otoparklar',
  },
  {
    href: cityRestaurantsPath,
    icon: 'restaurants',
    label: 'Kent Lokantaları',
  },
  {
    href: '/tuvaletler',
    icon: 'toilets',
    label: 'Yakınımdaki Tuvaletler',
  },
  {
    href: `#${homePharmacySectionId}`,
    icon: 'pharmacy',
    label: 'Yakınımdaki Nöbetçi Eczaneler',
  },
  {
    href: '/saglik-ocaklari',
    icon: 'clinic',
    label: 'Sağlık Ocakları',
  },
  {
    href: '/atmler',
    icon: 'atm',
    label: 'ATM’ler',
  },
  {
    href: '/kargo-teslimat-noktalari',
    icon: 'cargo',
    label: 'Kargo ve Teslimat Noktaları',
  },
  {
    href: '/ucretsiz-wifi-noktalari',
    icon: 'wifi',
    label: 'Ücretsiz Wi-Fi Noktaları',
  },
  {
    href: '/halk-ekmek-bufeleri',
    icon: 'bread',
    label: 'Halk Ekmek Büfeleri',
  },
  {
    href: '/taksi-duraklari',
    icon: 'taxi',
    label: 'Taksi Durakları',
  },
  {
    href: '/semt-pazarlari',
    icon: 'market',
    label: 'Semt Pazarları',
  },
  {
    href: '/iletisim',
    icon: 'mail',
    label: 'İletişim',
  },
] as const satisfies readonly HomeActionItem[];

export const homeAccessibilityItems = [
  {
    href: '/engelsiz-erisim/engelsiz-mekanlar',
    icon: 'accessiblePlace',
    label: 'Engelsiz Mekânlar',
  },
  {
    href: '/engelsiz-erisim/engelsiz-otoparklar',
    icon: 'accessibleParking',
    label: 'Engelsiz Otoparklar',
  },
  {
    href: '/engelsiz-erisim/engelsiz-rota',
    icon: 'accessibility',
    label: 'Engelsiz Rota',
  },
] as const satisfies readonly HomeActionItem[];
