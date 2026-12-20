import { slugify } from './slugify.ts';

export const ESKISEHIR_BUS_PATH = '/otobus-hatlari/eskisehir';

export interface EskisehirBusLine {
  id: string;
  code: string;
  slug: string;
  color: string | null;
  name: string;
  sourceUrl: string;
}

export interface EskisehirBusDirection {
  id: 'outbound' | 'return';
  name: string;
  route: string[];
  schedules: { label: string; departures: { time: string; note: string | null }[] }[];
}

export interface EskisehirBusDetail extends EskisehirBusLine {
  updatedAt: string | null;
  notes: string[];
  directions: EskisehirBusDirection[];
  // Older snapshots predate the locator import. An explicit [] means no verified map.
  mapRoutes?: EskisehirMapRoute[];
}

export interface EskisehirMapRoute {
  id: string;
  direction: EskisehirBusDirection['id'];
  origin: string;
  destination: string;
  variant: string;
  polyline: string;
  stops: { id: string; name: string; code?: string; latitude: number; longitude: number }[];
}

export const ESKISEHIR_MAP_URL = 'https://nimbus.wialon.com/locator/4d5af2578d1f42adabc3165aa4456953';

export function isEskisehirLineSlug(slug: string): boolean {
  return /^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

export function eskisehirBusLinePath(slug: string): string {
  return `${ESKISEHIR_BUS_PATH}/${encodeURIComponent(slug)}`;
}

export function eskisehirLineLabel({ color, code }: Pick<EskisehirBusLine, 'color' | 'code'>): string {
  if (!color) return code;
  return `${color.charAt(0).toLocaleUpperCase('tr-TR')}${color.slice(1).toLocaleLowerCase('tr-TR')} ${code}`;
}

const lineBadgeColors: Partial<Record<string, string>> = {
  siyah: 'bg-gray-900 text-white',
  kirmizi: 'bg-red-700 text-white',
  mavi: 'bg-blue-700 text-white',
  beyaz: 'border border-gray-300 bg-white text-gray-900',
  yesil: 'bg-green-700 text-white',
  sari: 'bg-amber-100 text-amber-950',
  turuncu: 'bg-orange-100 text-orange-950',
};

export function eskisehirLineBadgeClass(color: string | null): string {
  return (color && lineBadgeColors[slugify(color)]) || 'bg-brand-soft-blue/10 text-brand-dark-blue';
}
