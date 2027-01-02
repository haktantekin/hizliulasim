import { placeRoute, roadUrl } from '@/lib/maps/road-url';
import { venuePaths } from '@/lib/workplaces';
import type { FollowTarget } from '@/lib/transit/journey-follow';
import type { Coordinate } from '@/lib/transit/contracts';
import { dutyScheduleLabel, pharmacySources } from '@/lib/transit/duty-pharmacies';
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
  zoom?: number;
  preserveZoom?: boolean;
}

export interface TransitMapControls {
  zoomIn: () => void;
  zoomOut: () => void;
}

export interface TransitExploreMapViewProps {
  neighborhood?: import('@/lib/transit/nearby-access').Neighborhood;
  paused?: boolean;
  camera?: { current: TransitMapPosition | null };
  selectedLocation?: PlannerLocation;
  journeyTarget?: FollowTarget;
  following?: boolean;
  model: TransitMapModel | null;
  points: Record<TransitPointLayer, TransitExplorePoint[]>;
  onSelectDestination: (point: TransitExplorePoint) => void;
  onOpenNearby: (anchor: PlannerLocation) => void;
  onUnavailable: () => void;
  mapInsets: TransitMapInsets;
  currentPosition: TransitMapPosition | null;
  focusPosition: TransitMapPosition | null;
  onGoogleReady?: () => void;
  onPickOrigin?: (coordinate: Coordinate) => void;
  onControlsReady: (controls: TransitMapControls | null) => void;
}

export const EMPTY_TRANSIT_MAP_INSETS: TransitMapInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export const TRANSIT_MAP_DESKTOP_QUERY = '(min-width: 48rem)';
export const TRANSIT_EXPLORE_CENTER: Coordinate = [41.015, 28.979];
export const TRANSIT_POINT_LAYERS = {
  guides: {
    label: 'Nasıl Gidilir', color: '#304269',
    pictogram: 'M12 17c-1.4-1.3-4.5-4.1-4.5-7a4.5 4.5 0 1 1 9 0c0 2.9-3.1 5.7-4.5 7ZM13 10a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z',
  },
  toilets: {
    label: 'Tuvaletler', color: '#08776e',
    pictogram: 'M7 11.5v-5h4v5m-4 0h10v1a4 4 0 0 1-4 4h-1V18H8.5v-2.8A4 4 0 0 1 7 12.5Z',
  },
  parking: {
    label: 'Otoparklar', color: '#1859b7', pictogram: 'M9.5 17V6.5h3.2a3.2 3.2 0 0 1 0 6.4H9.5',
  },
  library: {
    label: 'Kütüphaneler', color: '#4338ca', pictogram: 'M3 4h4v16H3zM9 4h4v16H9zM15 5l4-1 3 15-4 1zM3 8h4M9 8h4',
  },
  cafes: {
    label: 'Kafeler', color: '#92400e', pictogram: 'M3 8h14v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM17 8h2a3 3 0 1 1 0 6h-2M2 21h17M6 3v2m4-2v2m4-2v2',
  },
  work: {
    label: 'Çalışılabilecek Mekanlar', color: '#0f766e', pictogram: 'M4 5h16v11H4zM4 16l-2 3h20l-2-3',
  },
  market: {
    label: 'Semt pazarları', color: '#4d7c0f', pictogram: 'M3 10h18l-2 10H5zM7 10l4-7M17 10l-4-7M9 14v3M15 14v3',
  },
  taxi: {
    label: 'Taksi durakları', color: '#a16207', pictogram: 'M4 12l2-5h12l2 5v6H4zM4 12h16M7 15h1M16 15h1M6 18v2M18 18v2M10 7V4h4v3',
  },
  bread: {
    label: 'Halk Ekmek', color: '#b45309', pictogram: 'M12 21V6M12 8Q7 5 12 2Q17 5 12 8ZM12 13Q5 13 5 7Q12 7 12 13ZM12 13Q19 13 19 7Q12 7 12 13ZM12 19Q5 19 5 13Q12 13 12 19ZM12 19Q19 19 19 13Q12 13 12 19Z',
  },
  wifi: {
    label: 'Ücretsiz Wi-Fi', color: '#0e7490', pictogram: 'M3 9Q12 2 21 9M6 12Q12 7 18 12M9 15Q12 12 15 15M12 18h.1',
  },
  cargo: {
    label: 'Kargo ve Teslimat', color: '#6d28d9', pictogram: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8M8 6l8 4',
  },
  atms: {
    label: 'ATM’ler', color: '#047857', pictogram: 'M5.5 7.5h13v9h-13zM10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 12h.2M16 12h-.2',
  },
  clinics: {
    label: 'Sağlık Ocakları', color: '#0369a1', pictogram: 'M6 17V7h12v10H6ZM9 12h6m-3-3v6',
  },
  fuel: {
    label: 'Benzin İstasyonları', color: '#c2410c',
    pictogram: 'M5.5 17h9M7 17V6h6v11M7 10h6m0 1h1.5v3.5a1.5 1.5 0 0 0 3 0V9l-2-2m1 1v2h1',
  },
  restaurants: {
    label: 'Kent Lokantaları', color: '#a65014',
    pictogram: 'M6.5 6.5v3a2.5 2.5 0 0 0 5 0v-3M9 6.5V17M17.5 6c-2 1.5-3 4-3 6h3m0-6v11',
  },
  pharmacies: {
    label: 'Nöbetçi Eczaneler', color: '#b91c1c', pictogram: 'M8 11h8m-4-4v8',
  },
} as const satisfies Record<TransitPointLayer, { label: string; color: string; pictogram: string }>;

export const TRANSIT_POINT_PIN_SIZE = { width: 24, height: 29, pixelRatio: 2 };

export function createTransitPointPin(layer: TransitPointLayer) {
  const { width, height, pixelRatio } = TRANSIT_POINT_PIN_SIZE;
  const { color, pictogram } = TRANSIT_POINT_LAYERS[layer];
  const pin = document.createElement('canvas');
  pin.width = width * pixelRatio;
  pin.height = height * pixelRatio;
  const drawing = pin.getContext('2d');
  if (!drawing) return null;

  drawing.scale(pixelRatio, pixelRatio);
  drawing.fillStyle = color;
  drawing.strokeStyle = '#ffffff';
  drawing.lineWidth = 2;
  drawing.lineJoin = 'round';
  drawing.lineCap = 'round';
  const outline = new Path2D('M12 27C9 24 3 17.5 3 11a9 9 0 1 1 18 0c0 6.5-6 13-9 16Z');
  drawing.fill(outline);
  drawing.stroke(outline);
  drawing.lineWidth = layer === 'pharmacies' ? 2 : 1.4;
  drawing.stroke(new Path2D(pictogram));
  return { pin, drawing };
}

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
    const address = typeof point.address === 'string' ? point.address.trim() : '';
    return [{ id, name, latitude, longitude,
      ...(address && { address }),
      ...(typeof href === 'string' && /^\/(?![\\/])[^\\\s]*$/u.test(href) ? { href } : {}),
    }];
  });
}

export function createTransitPointPopup(
  layer: TransitPointLayer,
  point: TransitExplorePoint,
  onSelectDestination: TransitExploreMapViewProps['onSelectDestination'],
  onOpenNearby: TransitExploreMapViewProps['onOpenNearby'],
) {
  const isRestaurant = layer === 'restaurants';
  const isParking = layer === 'parking';
  const directory = layer === 'cafes' || layer === 'work' || layer === 'library' || layer === 'market' || layer === 'taxi' || layer === 'bread' || layer === 'wifi' || layer === 'cargo' || layer === 'atms' || layer === 'clinics';
  const isPharmacy = layer === 'pharmacies';
  const content = document.createElement('div');
  content.className = 'grid min-w-36 max-w-60 gap-1 pt-1 text-sm text-gray-800';
  const category = document.createElement('span');
  category.className = 'text-xs font-medium';
  category.style.color = TRANSIT_POINT_LAYERS[layer].color;
  category.textContent = isParking ? (point.id.startsWith('i') ? 'İSPARK' : 'Otopark') : isRestaurant ? 'Kent Lokantası'
    : layer === 'toilets' ? 'Tuvalet' : TRANSIT_POINT_LAYERS[layer].label;
  const title = document.createElement('strong');
  title.textContent = point.name;
  content.append(category, title);

  if ((directory || isRestaurant || isParking || layer === 'fuel') && point.address) {
    const address = document.createElement('span');
    address.className = 'text-xs wrap-break-word';
    address.textContent = point.address;
    content.append(address);
  }

  if (directory) {
    if (layer === 'atms' || point.canRoute === true) {
      const link = document.createElement('a');
      link.href = placeRoute(point);
      link.textContent = 'Yol Tarifi Al';
      link.className = 'inline-flex min-h-10 items-center font-semibold underline';
      content.append(link);
    }
    const list = document.createElement('a');
    list.href = layer === 'cafes' || layer === 'work' ? (point.href ?? venuePaths[layer]) : layer === 'library' ? '/yakindaki-kutuphaneler' : layer === 'market' ? '/semt-pazarlari' : layer === 'taxi' ? '/taksi-duraklari' : layer === 'bread' ? '/halk-ekmek-bufeleri' : layer === 'wifi' ? '/ucretsiz-wifi-noktalari' : layer === 'cargo' ? '/kargo-teslimat-noktalari' : layer === 'atms' ? '/atmler' : '/saglik-ocaklari';
    list.textContent = layer === 'cafes' ? 'Kafe listesi' : layer === 'work' ? 'Çalışılabilecek Mekanlar' : layer === 'library' ? 'Kütüphaneler' : layer === 'market' ? 'Semt pazarları' : layer === 'taxi' ? 'Taksi durakları' : layer === 'bread' ? 'Halk Ekmek büfeleri' : layer === 'wifi' ? 'Wi-Fi noktaları listesi' : layer === 'cargo' ? 'Kargo ve teslimat listesi' : layer === 'atms' ? 'ATM listesi' : 'Sağlık ocakları listesi';
    list.className = 'inline-flex min-h-9 items-center text-xs underline';
    content.append(list);
    return content;
  }
  if (layer === 'fuel' || isParking) {
    const driving = document.createElement('a');
    driving.href = roadUrl(point.latitude, point.longitude, point.name, 'driving');
    driving.textContent = 'Araçla Yol Tarifi Al';
    driving.className = 'mt-1 inline-flex min-h-10 items-center justify-center rounded-md bg-brand-soft-blue px-3 text-xs font-semibold !text-white hover:bg-brand-dark-blue';
    content.append(driving);
    if (layer === 'fuel' || point.drivingOnly || !coordinatesInRouteSearchArea(point.latitude, point.longitude)) return content;
  }

  if (isPharmacy) {
    const pharmacy = point.pharmacy;
    if (pharmacy) {
      const hours = dutyScheduleLabel(pharmacy);
      for (const description of [
        `${pharmacy.district}, ${pharmacy.province}`,
        pharmacy.address,
        hours,
        pharmacy.phone,
        pharmacy.alternatePhone,
      ]) {
        if (!description) continue;
        const detail = document.createElement('span');
        detail.className = 'text-xs';
        detail.textContent = description;
        content.append(detail);
      }
    }
    for (const { label, url } of pharmacy ? pharmacySources(pharmacy) : []) {
      const source = document.createElement('a');
      source.textContent = label;
      source.href = url;
      content.append(source);
    }
    if (!coordinatesInRouteSearchArea(point.latitude, point.longitude)) {
      const link = document.createElement('a');
      link.href = placeRoute(point);
      link.textContent = 'Yol Tarifi Al';
      link.className = 'inline-flex min-h-10 items-center font-semibold underline';
      content.append(link);
      return content;
    }
  }

  const select = document.createElement('button');
  select.type = 'button';
  select.className = 'mt-1 min-h-10 rounded-md bg-brand-soft-blue px-3 text-xs font-semibold text-white hover:bg-brand-dark-blue';
  const useRouteLabel = isPharmacy || isRestaurant || isParking;
  select.textContent = isParking ? 'Toplu taşımayla git' : useRouteLabel ? 'Yol Tarifi Al' : 'Hedef olarak seç';
  select.addEventListener('click', () => {
    if (!useRouteLabel) select.textContent = 'Hedef seçildi';
    onSelectDestination(point);
  });
  content.append(select);
  if (isPharmacy) return content;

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
