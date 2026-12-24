import { cityRestaurantsPath } from './city-restaurants.ts';
import { transitFarePath, transitFareTitle } from './transit/fare-contract.ts';
import { walkingRoutesPath, walkingRoutesTitle } from './walkingRoutes.ts';

export type HomeActionIconKey = 'guide' | 'clock' | 'walking' | 'bus' | 'minibus' | 'ship' | 'train' | 'parking' | 'charging' | 'restaurants' | 'navigation' | 'calculator' | 'status' | 'toilets' | 'pharmacy' | 'clinic' | 'atm' | 'cargo' | 'wifi' | 'bread' | 'taxi' | 'market' | 'mail' | 'fuel' | 'accessiblePlace' | 'accessibleParking' | 'accessibility';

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
    href: '/saat-bilgileri',
    icon: 'clock',
    label: 'Saat Bilgileri',
  },
  {
    href: walkingRoutesPath,
    icon: 'walking',
    label: walkingRoutesTitle,
  },
  {
    href: transitFarePath,
    icon: 'calculator',
    label: transitFareTitle,
  },
  {
    href: '/ulasim-durumu',
    icon: 'status',
    label: 'İstanbul Ulaşım Durumu',
  },
] as const satisfies readonly HomeActionItem[];

const lines = [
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
] as const satisfies readonly HomeActionItem[];

const vehicles = [
  {
    href: '/taksi-duraklari',
    icon: 'taxi',
    label: 'Taksi Durakları',
  },
  {
    href: '/otopark-ucretleri',
    icon: 'parking',
    label: 'Otoparklar',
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
] as const satisfies readonly HomeActionItem[];

const nearby = [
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
    href: '/tuvaletler',
    icon: 'toilets',
    label: 'Yakınımdaki Tuvaletler',
  },
  {
    href: '/ucretsiz-wifi-noktalari',
    icon: 'wifi',
    label: 'Ücretsiz Wi-Fi Noktaları',
  },
] as const satisfies readonly HomeActionItem[];

const food = [
  {
    href: cityRestaurantsPath,
    icon: 'restaurants',
    label: 'Kent Lokantaları',
  },
  {
    href: '/halk-ekmek-bufeleri',
    icon: 'bread',
    label: 'Halk Ekmek Büfeleri',
  },
  {
    href: '/semt-pazarlari',
    icon: 'market',
    label: 'Semt Pazarları',
  },
] as const satisfies readonly HomeActionItem[];

const services = [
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

export const homePrimaryGroups = [homeGuideItems, lines, vehicles] as const;
export const homeAdditionalGroups = [nearby, food, services, homeAccessibilityItems] as const;
export const homeServiceItems = [...vehicles, ...nearby, ...food, ...services] as const;
