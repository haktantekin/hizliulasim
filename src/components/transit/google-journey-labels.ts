type Rect = { x: number; y: number; width: number; height: number };
type Size = Pick<Rect, 'width' | 'height'>;
type Pixel = Pick<Rect, 'x' | 'y'>;

function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.width + 5 && a.x + a.width + 5 > b.x &&
    a.y < b.y + b.height + 5 && a.y + a.height + 5 > b.y;
}

// Prefer the outward edge of the route. A long name can move above or
// beside its pin when the buttons or the dashed-line legend are in the way.
export function placeJourneyLabel(pin: Pixel, size: Size, viewport: Size, avoid: Rect[], below: boolean) {
  if (pin.x < 0 || pin.y < 0 || pin.x > viewport.width || pin.y > viewport.height) return;
  const { width, height } = size;
  const clamp = (p: number, extent: number) => Math.max(6, Math.min(extent - 6, p));
  const maxX = viewport.width - width;
  const maxY = viewport.height - height;
  const x = clamp(pin.x - width / 2, maxX);
  const y = clamp(pin.y - height / 2, maxY);
  const vertical = [
    { side: 'above', x, y: pin.y - height - 15 },
    { side: 'below', x, y: pin.y + 15 },
  ];
  if (below) vertical.reverse();
  const choices = [
    ...vertical,
    { side: 'right', x: pin.x + 16, y },
    { side: 'left', x: pin.x - width - 16, y },
  ];
  const free = (r: Pixel) => r.x >= 5 && r.y >= 5 && r.x <= maxX - 5 && r.y <= maxY - 5 &&
    !avoid.some(box => intersects({ ...size, ...r }, box));
  const best = choices.find(free);
  if (best) return { ...size, ...best };
  // On a very short screen snap to the nearest free edge. Do not point
  // at a different stop when the label is no longer next to its anchor.
  const freeEdges = avoid.flatMap(box => [
    { x, y: box.y - height - 6 }, { x, y: box.y + box.height + 6 },
    { x: box.x - width - 6, y }, { x: box.x + box.width + 6, y },
  ]).filter(free);
  const cost = (p: Pixel) => Math.abs(p.x - x) + Math.abs(p.y - y);
  const edge = freeEdges.sort((a,b) => cost(a) - cost(b))[0];
  return edge && { ...size, ...edge, side: 'edge' };
}
