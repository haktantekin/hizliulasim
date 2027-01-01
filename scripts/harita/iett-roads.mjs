// The public IETT route map publishes one WGS84 LINESTRING between each pair of stops.
function point(x, y) {
  const lng = Number(x),
    lat = Number(y);
  if (!(lng > 27 && lng < 31 && lat > 40 && lat < 42)) throw Error('Bad IETT coordinates');
  return [+lng.toFixed(6), +lat.toFixed(6)];
}
const gap = ([x, y], [a, b]) => Math.hypot((x - a) * 84000, (y - b) * 111000);

// Some İETT segments run past their destination and repeat the beginning of
// the next segment. Trim only a verified overlap at the shared platform.
function trimOverlap(path, previousStart, next, platform) {
  const start = next[0];
  if (gap(platform, start) > 60 || gap(path.at(-1), start) > 600) return false;
  const lower = Math.max(previousStart, path.length - 48);
  for (let i = path.length - 3; i >= lower; i--) {
    const a = path[i], b = path[i + 1];
    if (gap(a, start) > 160 || gap(b, start) > 160) continue;
    const dx = (b[0] - a[0]) * 84000, dy = (b[1] - a[1]) * 111000;
    const t = ((start[0] - a[0]) * 84000 * dx + (start[1] - a[1]) * 111000 * dy) / (dx * dx + dy * dy);
    if (!(t >= 0 && t <= 1) || gap(start, [a[0] + dx * t / 84000, a[1] + dy * t / 111000]) > 15) continue;
    // The tail must follow the next section in order and end on its trace.
    let j = 1;
    for (let k = i + 1; k < path.length; k++) {
      const tolerance = k === path.length - 1 ? 15 : 30;
      while (j < Math.min(next.length, 48) && gap(path[k], next[j]) > tolerance) j++;
      if (j >= Math.min(next.length, 48)) return false;
    }
    if (j < 2) return false;
    path.length = i + 1;
    return true;
  }
  return false;
}

export function parseRoad(rows) {
  if (!Array.isArray(rows) || rows.length !== 1) throw Error('Missing route');
  const { stationPlaces, line } = rows[0];
  if (
    !Array.isArray(stationPlaces) ||
    stationPlaces.length < 2 ||
    stationPlaces.length > 350 ||
    typeof line !== 'string' ||
    line.length > 1500000
  )
    throw Error('Incomplete route');
  const stops = stationPlaces.map((s) => ({ name: s.stationName.trim(), point: point(s.lng, s.lat) }));
  const parts = line.split('|').filter((s) => s.trim());
  const path = [];
  let previousStart = 0;
  for (const [i, part] of parts.entries()) {
    const match = /^\s*LINESTRING\s*\(([^()]+)\)\s*$/i.exec(part);
    if (!match) throw Error('Missing line segment');
    const chunk = match[1].split(',').map((pair) => point(...pair.trim().split(/\s+/)));
    if (chunk.length < 2) throw Error('Broken path');
    if (path.length && gap(path.at(-1), chunk[0]) > 160 &&
      (parts.length !== stops.length - 1 || !trimOverlap(path, previousStart, chunk, stops[i].point))) {
      throw Error('Broken path');
    }
    previousStart = path.length && gap(path.at(-1), chunk[0]) <= 0.1 ? path.length - 1 : path.length;
    for (const p of chunk) if (!path.length || gap(path.at(-1), p) > 0.1) path.push(p);
  }
  if (path.length < 2 || gap(path[0], stops[0].point) > 180 || gap(path.at(-1), stops.at(-1).point) > 180)
    throw Error('Inconsistent route');
  return { stops, path };
}

export async function loadRoad(route) {
  if (!/^[A-Z0-9-]{1,16}_[DG]_D0$/.test(route)) throw Error('Bad route ID');
  const response = await fetch('https://iett.istanbul/tr/RouteStation/GetRoutePinV2?q=' + route, {
    signal: AbortSignal.timeout(5500),
    redirect: 'error',
  });
  if (!response.ok) throw Error('IETT ' + response.status);
  const rows = await response.json();
  // A missing branch is a normal result, distinct from an unavailable upstream.
  return Array.isArray(rows) && !rows.length ? null : parseRoad(rows);
}
