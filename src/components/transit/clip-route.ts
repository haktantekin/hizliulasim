type XY = {x: number; y: number};

// Keep the accumulated path length even where a line leaves the viewport.
// Otherwise dots and dashes slide each time the camera crosses a tile edge.
export function clipRoute(points: XY[], width: number, height: number, shiftX = 0, shiftY = 0) {
  const parts: { offset: number; path: XY[] }[] = [];
  let length = 0;
  let open: XY[] | undefined;
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i];
    const dx = b.x-a.x, dy = b.y-a.y;
    const distance = Math.hypot(dx,dy);
    if (!distance) continue;
    let lo = 0, hi = 1;
    // Liang-Barsky, including segments parallel to a viewport edge.
    function cut(p: number, q: number) {
      if (!p) return q >= 0;
      if (p < 0) lo = Math.max(lo, q/p);
      else hi = Math.min(hi, q/p);
      return lo < hi;
    }
    // Translate while clipping. A long route can have thousands of
    // points outside the screen that never need a translated object.
    const x = a.x + shiftX, y = a.y + shiftY;
    const inside = cut(-dx,x) && cut(dx,width-x) && cut(-dy,y) && cut(dy,height-y);
    if (inside) {
      if (!open || lo > 0) {
        open = [{x:x+dx*lo, y:y+dy*lo}];
        parts.push({offset:length+distance*lo, path:open});
      }
      open.push(hi < 1 ? {x:x+dx*hi, y:y+dy*hi} : {x:b.x+shiftX, y:b.y+shiftY});
    }
    if (!inside || hi < 1) open = undefined;
    length += distance;
  }
  return parts;
}
