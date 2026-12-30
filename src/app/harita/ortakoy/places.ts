import { routes, mosque } from './data';
import { initialFilters, layers, visibleLayer, type Filters } from './layers';
import type { Map as CityMap } from 'maplibre-gl';
import type { MapRow } from './groves';
import type { Point } from './engine-types';

export type CityPlace = {
  point: Point;
  name: string;
  category: string;
  href?: string;
  stopCode?: string;
  platforms?: { name: string; code: string }[];
};
const types: Record<string, string> = {
  guide: 'Ulaşım Rehberi',
  bus_stop: 'Otobüs durağı',
  bus_station: 'Otobüs terminali',
  station: 'İstasyon',
  ferry_terminal: 'Vapur iskelesi',
  tram_stop: 'Tramvay durağı',
  stop: 'Toplu taşıma durağı',
  hospital: 'Hastane',
  university: 'Üniversite',
  mall: 'Alışveriş merkezi',
  museum: 'Müze',
  park: 'Park',
  place_of_worship: 'İbadet yeri',
  attraction: 'Gezilecek yer',
  stadium: 'Stadyum',
  library: 'Kütüphane',
  castle: 'Kale',
  cinema: 'Sinema',
  monument: 'Anıt',
  school: 'Okul',
  courthouse: 'Adliye',
  townhall: 'Belediye',
  theatre: 'Tiyatro',
  marketplace: 'Pazar',
  beach: 'Plaj',
  pharmacy: 'Eczane',
  restaurant: 'Restoran',
  cafe: 'Kafe',
  gallery: 'Galeri',
  community_centre: 'Kültür merkezi',
  arts_centre: 'Sanat merkezi',
  theme_park: 'Tema parkı',
  aquarium: 'Akvaryum',
  zoo: 'Hayvanat bahçesi',
};
const rail = new Set(['station', 'tram_stop', 'ferry_terminal', 'bus_station', 'stop']);
const landmark = new Set([
  'guide',
  'museum',
  'university',
  'castle',
  'mall',
  'attraction',
  'hospital',
  'stadium',
  'library',
  'theatre',
]);

type Box = { l: number; r: number; t: number; b: number };
const overlaps = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

// Marker positions follow MapLibre. Rank and place labels only when the visible
// neighbourhood changes, without measuring DOM nodes or starting a second loop.
export function placeOverlay(root: HTMLElement, map: CityMap, open: (p: CityPlace) => void) {
  const container = document.createElement('div');
  container.className = 'hu22-city-points';
  root.appendChild(container);
  const pool: { button: HTMLButtonElement; use: SVGUseElement; label: HTMLElement; place?: CityPlace }[] =
    [];
  const ns = 'http://www.w3.org/2000/svg';
  function create() {
    const button = document.createElement('button');
    button.className = 'hu22-city-pin';
    button.type = 'button';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(ns, 'use');
    svg.append(use);
    const label = document.createElement('span');
    button.append(svg, label);
    const item: (typeof pool)[number] = { button, use, label };
    button.onclick = () => {
      if (item.place) open(item.place);
    };
    pool.push(item);
    container.append(button);
    return item;
  }
  function position() {
    for (const { button, place } of pool) {
      if (!place) break;
      const { x, y } = map.project(place.point);
      button.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
    }
  }
  function display(
    rows: MapRow[],
    filters: Filters = initialFilters,
    near = false,
    route: 'D' | 'G' = 'G',
    lineStops?: readonly { point: Point }[],
  ) {
    const z = map.getZoom();
    const w = root.clientWidth,
      h = root.clientHeight;
    const simple = filters.visible.every((k) => initialFilters.visible.includes(k));
    const max = w < 700 ? (z < 16 ? 5 : z < 17 ? (simple ? 7 : 10) : 12) : simple ? 18 : 30;
    const obstacles: Box[] = [
      { l: w - 76, r: w, t: h - 270, b: h },
      { l: w - 149, r: w, t: 0, b: 146 },
    ];
    // The opposite platform may carry a different code at nearly the same
    // location. Leave the selected line's stops and their labels unobstructed.
    if (lineStops) {
      for (const { point } of lineStops) {
        const { x, y } = map.project(point);
        if (x > -60 && x < w + 60 && y > -55 && y < h + 55)
          obstacles.push({ l: x - 52, r: x + 52, t: y - 40, b: y + 45 });
      }
    }
    if (near) {
      obstacles.push({ l: 0, r: Math.min(415, w), t: h - 230, b: h });
      const fixed = [
        ...(filters.visible.includes('bus') ? routes[route].stops : []),
        ...(filters.visible.includes('guides') ? [mosque] : []),
      ];
      for (const pin of fixed) {
        const { x, y } = map.project(pin.point);
        obstacles.push({ l: x - 50, r: x + 50, t: y - 22, b: y + 53 });
      }
    }
    const activeCode = root.dataset.activeStop;
    const chosen = root.dataset.choice;
    const entries = [];
    const platforms = new Map<string, { name: string; code: string }[]>();
    for (const row of rows) {
      const [a, b, k, name, href] = row;
      const layer = visibleLayer(row, filters);
      if (!layer) continue;
      const point: Point = [a / 100000, b / 100000];
      const { x, y } = map.project(point);
      if (x < 19 || x > w - 19 || y < 99 || y > h - 108) continue;
      const bus = k === 'bus_stop';
      if (bus && href) {
        const key = a + ',' + b;
        const group = platforms.get(key) ?? [];
        group.push({ name, code: href });
        platforms.set(key, group);
      }
      const icon = bus
        ? 'bus'
        : rail.has(k)
          ? 'station'
          : k === 'park'
            ? 'park'
            : layer === 'guides'
              ? 'guide'
              : layers[k as keyof typeof layers]
                ? 'service'
                : 'place';
      const boost = initialFilters.visible.includes(layer) ? 0 : 10 + filters.visible.indexOf(layer);
      const priority =
        (layer === 'guides' ? 0 : rail.has(k) ? 1 : bus ? 2 : landmark.has(k) ? 3 : 4) - boost;
      entries.push({
        point,
        name,
        href,
        k,
        x,
        y,
        icon,
        layer,
        priority: bus && href && href === activeCode ? -100 : chosen === a + ',' + b ? -90 : priority,
        distance: Math.abs(x - w / 2) + Math.abs(y - h / 2),
      });
    }
    entries.sort((a, b) => a.priority - b.priority || a.distance - b.distance);
    let used = 0;
    const seen = new Set<string>();
    for (const { point, name, href, k, x, y, icon, layer } of entries) {
      if (used === max) break;
      const target = { l: x - 22, r: x + 22, t: y - 22, b: y + 22 };
      if (obstacles.some((box) => overlaps(target, box))) continue;
      const width = Math.min(136, Math.max(48, name.length * (k === 'bus_stop' ? 9 : 7) + 10));
      let labelBox;
      if (!seen.has(name) && name !== 'Otobüs durağı') {
        for (const dy of [18, -52]) {
          const box = { l: x - width / 2, r: x + width / 2, t: y + dy, b: y + dy + 34 };
          if (
            box.l > 5 &&
            box.r < w - 5 &&
            box.t >= 86 &&
            box.b < h - 93 &&
            !obstacles.some((o) => overlaps(o, box))
          ) {
            labelBox = box;
            break;
          }
        }
      }
      if (labelBox) {
        obstacles.push(labelBox);
        seen.add(name);
      }
      obstacles.push(target);
      const item = pool[used] ?? create();
      used++;
      const category = layer === 'work' ? layers.work : (types[k] ?? layers[layer]);
      const stopCode = k === 'bus_stop' && href && /^\d{1,12}$/.test(href) ? href : undefined;
      const group =
        stopCode && platforms.get(Math.round(point[0] * 100000) + ',' + Math.round(point[1] * 100000));
      item.place = {
        name,
        point,
        category,
        href: href?.startsWith('/ulasim-rehberi/') ? href : undefined,
        stopCode,
        platforms: group && group.length > 1 ? group : undefined,
      };
      item.button.classList.toggle('chosen', !!stopCode && stopCode === activeCode);
      if (stopCode) item.button.dataset.stopCode = stopCode;
      else delete item.button.dataset.stopCode;
      item.button.dataset.layer = layer;
      item.use.setAttribute(
        'href',
        '#hu22-symbol-' + (icon === 'service' ? layer : icon === 'guide' ? 'place' : icon),
      );
      item.button.dataset.icon = icon;
      item.button.setAttribute(
        'aria-label',
        stopCode ? name + ' · Durak ' + stopCode : name === category ? name : name + ' · ' + category,
      );
      item.label.textContent = labelBox ? name : '';
      item.label.style.width = width + 'px';
      item.label.className = labelBox && labelBox.b < y ? 'above' : '';
      item.button.hidden = false;
    }
    for (let i = used; i < pool.length; i++) {
      pool[i].button.hidden = true;
      pool[i].place = undefined;
    }
    position();
  }
  map.on('move', position);
  return {
    display,
    destroy() {
      map.off('move', position);
      container.remove();
    },
  };
}
