import { formatTransitDistance } from '@/lib/transit/distance';
import { obstacleColor, sidewalkGapColor } from '@/lib/transit/mobility';
import type { WarningLayer, WalkWarning } from '@/lib/transit/walk-access';
import type { AccessPoint } from '@/lib/transit/nearby-access';

export const warningIcons = {
  ramp: { name: 'Rampa kaydı', color: '#1657a1', path: 'M2 20h20V9L2 20ZM3 12 18 4m-5-1 5 1-1 5' },
  sidewalk: { name: 'Kaldırım bilgisi eksik', color: sidewalkGapColor, path: 'M6 8a6 6 0 1 1 9 5q-3 1-3 3m0 4v.1' },
  steps: { name: 'Merdiven', color: obstacleColor, path: 'M2 20h5v-5h5v-5h5V5h5' },
  kerb: { name: 'Yüksek kaldırım', color: obstacleColor, path: 'M2 19h11V9h9M7 4v10m-3-3 3 3 3-3' },
  steep: { name: 'Dik eğim', color: obstacleColor, path: 'M3 20h18V8L3 20ZM3 12 13 4m-5 0h5v5' },
};

type Spot = { x: number; y: number };
// Pixel offsets apply only to the buttons. The line, camera and underlying
// geographic positions must never move when the map zooms.
export function spreadWarnings(pins: (Spot & { node: HTMLButtonElement })[], endpoints: Spot[]) {
  const placed: Spot[] = [];
  for (const { x, y, node } of pins) {
    let shift = 0,
      rise = 6;
    search: for (const dy of [6, 40, 74]) {
      for (const dx of [0, -22, 22, -36, 36, -58, 58]) {
        const free = (p: Spot, gap: number) => Math.hypot(p.x - x - dx, p.y - y + 15 + dy) >= gap;
        if (placed.every((p) => free(p, 35)) && endpoints.every((p) => free(p, 28))) {
          shift = dx;
          rise = dy;
          break search;
        }
      }
    }
    placed.push({ x: x + shift, y: y - 15 - rise });
    const translate = shift + 'px -' + rise + 'px';
    if (node.style.translate === translate) continue;
    node.style.translate = translate;
    node.style.setProperty('--tail', Math.hypot(shift, 15 + rise) - 14 + 'px');
    node.style.setProperty('--angle', Math.atan2(shift, 15 + rise) + 'rad');
  }
}

export function warningPin(item: WalkWarning | AccessPoint, layer: WarningLayer | null, showPopup: (content: HTMLElement) => void) {
  const node = document.createElement('button');
  const icon = warningIcons[item.kind];
  const report = item.kind === 'sidewalk' && item.gap && layer?.report;
  const label = (report ? 'Kaldırım ve rampa bildir · ' : '') + item.title +
    ('meters' in item ? ' · ' + formatTransitDistance(item.meters) : '') + ' · ' + item.detail;
  node.type = 'button';
  node.className = 'hu-walk-pin';
  node.title = label;
  if (layer) node.dataset.warning = item.kind;
  else node.dataset.nearbyAccess = item.kind;
  node.setAttribute('aria-label', label);
  if (report) {
    node.setAttribute('aria-haspopup', 'dialog');
    // MapLibre recognises a double tap from touch events before click fires.
    // Reopening a report must not also zoom the map or swallow the second tap.
    for (const type of ['touchstart', 'touchend', 'dblclick']) {
      node.addEventListener(type, event => event.stopPropagation());
    }
  }
  if (layer) node.setAttribute('aria-pressed', String(layer.selected === item));
  node.style.setProperty('--pin-color', icon.color);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', icon.path);
  svg.append(path);
  node.append(svg);
  node.onclick = (e) => {
    e.stopPropagation();
    if ('meters' in item) {
      if (report) return report(item);
      if (layer?.select) return layer.select(item);
    }
    // The turn-by-turn panel replaces the results while navigating.
    const content = document.createElement('div');
    if (!layer) content.className = 'hu-access-detail';
    const head = document.createElement('strong');
    head.textContent = item.title;
    content.append(head);
    for (const value of [item.detail, 'Bebek arabası · ' + item.stroller, 'Tekerlekli sandalye · ' + item.chair]) {
      const row = document.createElement('div');
      row.textContent = value;
      content.append(row);
    }
    if (item.osm) {
      const link = document.createElement('a');
      link.href = 'https://www.openstreetmap.org/' + item.osm;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '© OpenStreetMap';
      content.append(link);
    }
    showPopup(content);
  };
  return node;
}
