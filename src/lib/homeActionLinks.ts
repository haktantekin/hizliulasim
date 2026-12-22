import { cityRestaurantsPath } from './city-restaurants.ts';
import { transitFarePath, transitFareTitle } from './transit/fare-contract.ts';

export type HomeActionIconKey = 'guide' | 'bus' | 'minibus' | 'ship' | 'train' | 'parking' | 'charging' | 'restaurants' | 'navigation' | 'calculator' | 'status' | 'toilets' | 'pharmacy' | 'mail' | 'pin' | 'accessibility';

export type HomeActionItem = {
  href: string;
  icon: HomeActionIconKey;
  label: string;
  gradient: string;
};

export const homePharmacySectionId = 'yakindaki-eczaneler';

export const homeGuideItems = [
  {
    href: '/ulasim-rehberi',
    icon: 'guide',
    label: 'Ulaşım Rehberi',
    gradient: 'from-violet-600 to-indigo-700',
  },
  {
    href: '/yol-tarifi',
    icon: 'navigation',
    label: 'Yol Tarifi',
    gradient: 'from-brand-orange to-orange-600',
  },
  {
    href: '/otobus-hatlari',
    icon: 'bus',
    label: 'Otobüs Hatları',
    gradient: 'from-blue-600 to-blue-800',
  },
  {
    href: '/otobus-duraklari',
    icon: 'pin',
    label: 'Otobüs Durakları',
    gradient: 'from-teal-600 to-teal-800',
  },
  {
    href: '/minibus-hatlari',
    icon: 'minibus',
    label: 'Minibüs Hatları',
    gradient: 'from-cyan-600 to-teal-700',
  },
  {
    href: '/vapur-hatlari',
    icon: 'ship',
    label: 'Vapur Hatları',
    gradient: 'from-sky-700 to-indigo-800',
  },
  {
    href: '/rayli-sistemler',
    icon: 'train',
    label: 'Raylı Sistemler',
    gradient: 'from-blue-600 to-blue-800',
  },
  {
    href: transitFarePath,
    icon: 'calculator',
    label: transitFareTitle,
    gradient: 'from-emerald-700 to-teal-800',
  },
] as const satisfies readonly HomeActionItem[];

export const homeServiceItems = [
  {
    href: '/ulasim-durumu',
    icon: 'status',
    label: 'İstanbul Ulaşım Durumu',
    gradient: 'from-rose-700 to-pink-800',
  },
  {
    href: '/sarj-istasyonlari',
    icon: 'charging',
    label: 'Şarj İstasyonları',
    gradient: 'from-green-600 to-emerald-700',
  },
  {
    href: '/otopark-ucretleri',
    icon: 'parking',
    label: 'İSPARK OTOPARK',
    gradient: 'from-brand-soft-blue to-brand-dark-blue',
  },
  {
    href: cityRestaurantsPath,
    icon: 'restaurants',
    label: 'Kent Lokantaları',
    gradient: 'from-amber-700 to-orange-800',
  },
  {
    href: '/tuvaletler',
    icon: 'toilets',
    label: 'Yakınımdaki Tuvaletler',
    gradient: 'from-teal-600 to-cyan-700',
  },
  {
    href: `#${homePharmacySectionId}`,
    icon: 'pharmacy',
    label: 'Yakınımdaki Nöbetçi Eczaneler',
    gradient: 'from-red-700 to-rose-800',
  },
  {
    href: '/iletisim',
    icon: 'mail',
    label: 'İletişim',
    gradient: 'from-slate-700 to-slate-900',
  },
] as const satisfies readonly HomeActionItem[];

export const homeAccessibilityItems = [
  {
    href: '/engelsiz-erisim/engelsiz-mekanlar',
    icon: 'pin',
    label: 'Engelsiz Mekânlar',
    gradient: 'from-blue-600 to-blue-800',
  },
  {
    href: '/engelsiz-erisim/engelsiz-otoparklar',
    icon: 'parking',
    label: 'Engelsiz Otoparklar',
    gradient: 'from-violet-600 to-purple-800',
  },
  {
    href: '/engelsiz-erisim/engelsiz-rota',
    icon: 'accessibility',
    label: 'Engelsiz Rota',
    gradient: 'from-teal-700 to-emerald-800',
  },
] as const satisfies readonly HomeActionItem[];
