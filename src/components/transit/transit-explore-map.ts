import type { Coordinate } from '@/lib/transit/contracts';
import type { TransitMapMarker, TransitMapModel } from '@/lib/transit/map-model';
import type { TransitMapPoint, TransitPointLayer } from '@/lib/transit/points';
import { getModePresentation } from '@/lib/transit/presentation';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';
import type { PlannerLocation } from '@/lib/transit/share-url';

export type TransitExplorePoint = TransitMapPoint;

export interface TransitMapInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface TransitMapPosition {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export interface TransitMapControls {
  zoomIn: () => void;
  zoomOut: () => void;
}

export interface TransitExploreMapViewProps {
  model: TransitMapModel | null;
  points: Record<TransitPointLayer, TransitExplorePoint[]>;
  onSelectDestination: (point: TransitExplorePoint) => void;
  onOpenNearby: (anchor: PlannerLocation) => void;
  onUnavailable: () => void;
  mapInsets: TransitMapInsets;
  currentPosition: TransitMapPosition | null;
  focusPosition: TransitMapPosition | null;
  onControlsReady: (controls: TransitMapControls | null) => void;
}

export const EMPTY_TRANSIT_MAP_INSETS: TransitMapInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export const TRANSIT_MAP_DESKTOP_QUERY = '(min-width: 48rem)';
export const TRANSIT_EXPLORE_CENTER: Coordinate = [41.015, 28.979];
export const TRANSIT_POINT_LAYERS = {
  guides: { label: 'Nasıl Gidilir', color: '#304269' },
  toilets: { label: 'Tuvaletler', color: '#08776e' },
} as const satisfies Record<TransitPointLayer, { label: string; color: string }>;

export function getTransitMapPadding(insets: TransitMapInsets, width: number, height: number, margin = 0): TransitMapInsets {
  // Keep a usable map area when a panel expands on a short or narrow screen.
  function fitPair(start: number, end: number, size: number) {
    const total = start + end + 2 * margin;
    const scale = total ? Math.min(1, Math.max(0, size - 96) / total) : 1;
    return [Math.floor((start + margin) * scale), Math.floor((end + margin) * scale)];
  }
  const [left, right] = fitPair(insets.left, insets.right, width);
  const [top, bottom] = fitPair(insets.top, insets.bottom, height);
  return { top, right, bottom, left };
}

export function hasTransitMapInsetsChanged(previous: TransitMapInsets, current: TransitMapInsets) {
  return Math.max(
    Math.abs(previous.top - current.top), Math.abs(previous.right - current.right),
    Math.abs(previous.bottom - current.bottom), Math.abs(previous.left - current.left),
  ) >= 24;
}

export function createTransitLocationMarker() {
  const dot = document.createElement('div');
  dot.className = 'pointer-events-none size-[18px] rounded-full border-[3px] border-white bg-blue-600 shadow-md';
  dot.setAttribute('role', 'img');
  dot.setAttribute('aria-label', 'Haritadaki konumunuz');
  dot.title = 'Konumunuz';
  return dot;
}

export function readTransitExplorePoints(payload: unknown): TransitExplorePoint[] {
  if (!payload || typeof payload !== 'object' || !('points' in payload) || !Array.isArray(payload.points)) {
    throw new Error('Geçersiz harita noktaları');
  }
  return payload.points.flatMap((point: Partial<TransitExplorePoint> | null) => {
    if (!point || typeof point.id !== 'string' || typeof point.name !== 'string' || !point.name.trim()
      || typeof point.latitude !== 'number' || typeof point.longitude !== 'number'
      || !coordinatesInRouteSearchArea(point.latitude, point.longitude)) return [];
    const { id, name, latitude, longitude, href } = point;
    return [{ id, name, latitude, longitude, ...(typeof href === 'string' && /^\/(?![\\/])[^\\\s]*$/u.test(href) ? { href } : {}) }];
  });
}

export function createTransitPointPopup(
  layer: TransitPointLayer,
  point: TransitExplorePoint,
  onSelectDestination: TransitExploreMapViewProps['onSelectDestination'],
  onOpenNearby: TransitExploreMapViewProps['onOpenNearby'],
) {
  const content = document.createElement('div');
  content.className = 'grid min-w-36 max-w-60 gap-1 pt-1 text-sm text-gray-800';
  const category = document.createElement('span');
  category.className = 'text-xs font-medium';
  category.style.color = TRANSIT_POINT_LAYERS[layer].color;
  category.textContent = layer === 'guides' ? TRANSIT_POINT_LAYERS.guides.label : 'Tuvalet';
  const title = document.createElement('strong');
  title.textContent = point.name;
  content.append(category, title);

  const select = document.createElement('button');
  select.type = 'button';
  select.className = 'mt-1 min-h-10 rounded-md bg-brand-soft-blue px-3 text-xs font-semibold text-white hover:bg-brand-dark-blue';
  select.textContent = 'Hedef olarak seç';
  select.addEventListener('click', () => {
    select.textContent = 'Hedef seçildi';
    onSelectDestination(point);
  });
  content.append(select);

  const nearby = document.createElement('button');
  nearby.type = 'button';
  nearby.className = 'min-h-10 rounded-md border border-gray-200 bg-white px-3 text-xs font-semibold text-brand-dark-blue hover:bg-blue-50';
  nearby.textContent = 'Yakındaki seferler';
  nearby.addEventListener('click', () => onOpenNearby(point));
  content.append(nearby);

  if (point.href) {
    const link = document.createElement('a');
    link.href = point.href;
    link.className = 'inline-flex min-h-8 items-center font-medium underline underline-offset-2';
    link.textContent = 'Ulaşım rehberini aç';
    content.append(link);
  }
  return content;
}

export function createTransitRoutePopup({ points }: TransitMapMarker) {
  const list = document.createElement('ul');
  list.className = 'grid max-h-44 max-w-60 list-none gap-2 overflow-y-auto pr-2 text-sm text-gray-700';
  for (const { action, name, href, code, mode, lineCode, time } of points) {
    const row = document.createElement('li');
    row.className = 'grid gap-0.5';
    const heading = document.createElement('strong');
    heading.textContent = action;
    const label = document.createElement(href ? 'a' : 'span');
    label.className = 'font-semibold';
    label.textContent = name;
    if (label instanceof HTMLAnchorElement && href) {
      label.href = href;
      label.classList.add('underline', 'underline-offset-2');
    }
    const details = document.createElement('span');
    details.className = 'text-xs';
    details.textContent = [code, mode && getModePresentation(mode).label, lineCode, time].filter(Boolean).join(' · ');
    row.append(heading, label, details);
    list.append(row);
  }
  return list;
}
