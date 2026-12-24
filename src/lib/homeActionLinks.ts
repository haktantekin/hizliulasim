import { drawerContact, drawerGroups } from './siteNavigation.ts';

type MenuItem = (typeof drawerGroups)[number]['items'][number];
export type HomeActionIconKey = MenuItem['icon'] | 'status' | 'mail' | 'accessiblePlace' | 'accessibleParking';

export type HomeActionItem = {
  href: string;
  icon: HomeActionIconKey;
  label: string;
};

export const homePharmacySectionId = 'yakindaki-eczaneler';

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

function homeLinks(item: MenuItem): readonly HomeActionItem[] {
  if (item.icon === 'accessibility') return [];
  if (item.icon === 'pharmacy') {
    return [{ ...item, href: '#' + homePharmacySectionId, label: 'Yakınımdaki Nöbetçi Eczaneler' }];
  }
  return [item];
}

const [lines, tools, blog] = drawerGroups;
export const homeLineItems: readonly HomeActionItem[] = [
  ...lines.items,
  { href: '/ulasim-durumu', icon: 'status', label: 'İstanbul Ulaşım Durumu' },
];
export const homeGuideItems = blog.items;
export const homeServiceItems = tools.items.flatMap(homeLinks);
export const homeContact = drawerContact;

// Five line links plus nine tools make seven mobile rows and keep desktop tool rows complete.
export const visibleToolCount = 9;
