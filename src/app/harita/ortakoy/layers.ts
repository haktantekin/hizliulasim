import type { TransitPointLayer } from '../../../lib/transit/points.ts';
import type { MapRow } from './groves.ts';

export const layers = {
  bus: 'Otobüs durakları',
  stations: 'Metro, tramvay ve iskele',
  parking: 'Otoparklar',
  taxi: 'Taksi durakları',
  fuel: 'Benzin istasyonları',
  guides: 'Nasıl Gidilir',
  shopping: 'AVM’ler',
  parks: 'Parklar',
  cultural: 'Kültür ve tarih',
  hospitals: 'Hastaneler',
  education: 'Okullar ve üniversiteler',
  restaurants: 'Kent Lokantaları',
  cafes: 'Kafeler',
  work: 'Çalışılabilecek mekânlar',
  library: 'Kütüphaneler',
  dining: 'Restoranlar',
  pharmacies: 'Nöbetçi eczaneler',
  clinics: 'Sağlık ocakları',
  toilets: 'Tuvaletler',
  wifi: 'Ücretsiz Wi-Fi',
  atms: 'ATM’ler',
  market: 'Semt pazarları',
  bread: 'Halk Ekmek',
  cargo: 'Kargo ve teslimat',
  other: 'Diğer yerler',
  streets: 'Caddeler ve sokaklar',
  districts: 'İlçe ve mahalle adları',
} satisfies Record<
  | TransitPointLayer
  | 'bus'
  | 'stations'
  | 'shopping'
  | 'parks'
  | 'cultural'
  | 'hospitals'
  | 'education'
  | 'dining'
  | 'other'
  | 'streets'
  | 'districts',
  string
>;
export type Layer = keyof typeof layers;
export const basics: Layer[] = ['guides', 'bus', 'stations', 'streets', 'districts'];
export type Filters = { visible: Layer[]; features: string[] };
export const initialFilters: Filters = { visible: basics, features: [] };
export const facilities = { i: 'Wi-Fi', p: 'Priz', l: 'Laptopa uygun' };
const kindLayer: Record<string, Layer> = {
  bus_stop: 'bus',
  station: 'stations',
  bus_station: 'stations',
  stop: 'stations',
  tram_stop: 'stations',
  ferry_terminal: 'stations',
  mall: 'shopping',
  university: 'education',
  school: 'education',
  hospital: 'hospitals',
  park: 'parks',
  beach: 'parks',
  restaurant: 'dining',
  guide: 'guides',
  museum: 'cultural',
  theatre: 'cultural',
  castle: 'cultural',
  attraction: 'cultural',
  monument: 'cultural',
  gallery: 'cultural',
  place_of_worship: 'cultural',
  arts_centre: 'cultural',
  cinema: 'cultural',
  palace: 'cultural',
};
export function visibleLayer(row: MapRow, filters: Filters): Layer | undefined {
  const [, , kind, , meta = ''] = row;
  const { visible, features } = filters;
  if (meta.startsWith('/ulasim-rehberi/') && visible.includes('guides')) return 'guides';
  if (kind === 'cafes' || kind === 'work') {
    if (features.some((f) => !meta.includes(f))) return;
    if (visible.includes('work') && meta.includes('w')) return 'work';
    return kind === 'cafes' && visible.includes('cafes') ? 'cafes' : undefined;
  }
  const layer = kindLayer[kind] ?? (Object.hasOwn(layers, kind) ? (kind as Layer) : 'other');
  return visible.includes(layer) ? layer : undefined;
}
export function toggleFilter(filters: Filters, layer: Layer): Filters {
  const visible = filters.visible.includes(layer)
    ? filters.visible.filter((k) => k !== layer)
    : [...filters.visible, layer];
  return {
    visible,
    features: visible.includes('work') || visible.includes('cafes') ? filters.features : [],
  };
}
