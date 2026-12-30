// The public IETT route map publishes one WGS84 LINESTRING between each pair of stops.
function point(x, y) {
  const lng = Number(x),
    lat = Number(y);
  if (!(lng > 27 && lng < 31 && lat > 40 && lat < 42)) throw Error('Bad IETT coordinates');
  return [+lng.toFixed(6), +lat.toFixed(6)];
}
const gap = ([x, y], [a, b]) => Math.hypot((x - a) * 84000, (y - b) * 111000);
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
  for (const part of parts) {
    const match = /^\s*LINESTRING\s*\(([^()]+)\)\s*$/i.exec(part);
    if (!match) throw Error('Missing line segment');
    const chunk = match[1].split(',').map((pair) => point(...pair.trim().split(/\s+/)));
    if (chunk.length < 2 || (path.length && gap(path.at(-1), chunk[0]) > 160)) throw Error('Broken path');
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
