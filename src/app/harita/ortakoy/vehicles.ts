import line from './line.json' with { type: 'json' };

export type Vehicle = {
  id: string;
  point: [number, number];
  time: number;
  direction: 'G' | 'D' | null;
  stopCode: string;
};

const maxAgeMs = 180_000;
const corridorMeters = 110;
const stopDirections = new Map<string, 'G' | 'D'>();
for (const direction of ['G', 'D'] as const) {
  for (const stop of line[direction].stops) stopDirections.set(stop.code, direction);
}

function field(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function timestamp(value: unknown): number {
  const text = field(value);
  const local = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(text);
  const iso = local ? `${local[3]}-${local[2]}-${local[1]} ${local[4]}` : text;
  if (!/^\d{4}-\d{2}-\d{2} [0-2]\d:[0-5]\d:[0-5]\d$/.test(iso)) return NaN;
  // Parse as wall time first. Reject dates JS would otherwise roll into the next month.
  const wallTime = iso.replace(' ', 'T');
  const utc = Date.parse(wallTime + 'Z');
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 19) !== wallTime) return NaN;
  return utc - 3 * 60 * 60 * 1000; // İETT reports Istanbul time (UTC+03).
}

// Local WGS84 metres per degree around Ortaköy. Only the distance calculation
// uses the closest point on the road. Keep the provider's original coordinates.
export function inCorridor(
  [lng, lat]: Vehicle['point'],
  paths: number[][][] = [line.G.path, line.D.path],
  width = corridorMeters,
): boolean {
  if (width < 0) return false;
  for (let j = 0; j < paths.length; j++) {
    const path = paths[j];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      const dx = (b[0] - a[0]) * 84_075;
      const dy = (b[1] - a[1]) * 111_055;
      const px = (lng - a[0]) * 84_075;
      const py = (lat - a[1]) * 111_055;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      const x = px - t * dx,
        y = py - t * dy;
      if (x * x + y * y <= width * width) return true;
    }
  }
  return false;
}

export function readVehicles(
  input: unknown,
  now: number,
  code = '22',
  accept?: (vehicle: Vehicle, raw: { guzergahkodu: string; yon: string }) => boolean,
): {
  vehicles: Vehicle[];
  stale: number;
  outside: number;
} {
  const vehicles: Vehicle[] = [];
  let stale = 0;
  let outside = 0;
  const latest = new Map<string, { vehicle: Vehicle; raw: { guzergahkodu: string; yon: string } }>();
  for (const row of Array.isArray(input) ? input : []) {
    if (!row || field(row.hatkodu) !== code) continue;
    const id = field(row.kapino);
    const x = field(row.boylam).replace(',', '.');
    const y = field(row.enlem).replace(',', '.');
    if (!id || !x || !y) continue;
    const point: Vehicle['point'] = [Number(x), Number(y)];
    if (!point.every(Number.isFinite) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) continue;
    const time = timestamp(row.son_konum_zamani);
    const old = latest.get(id)?.vehicle;
    if (old && (!Number.isFinite(time) || (Number.isFinite(old.time) && old.time >= time))) continue;
    const stopCode = field(row.yakinDurakKodu);
    // The ring's route code can disagree with the local direction.
    latest.set(id, {
      vehicle: {
        id,
        point,
        time,
        stopCode,
        direction: code === '22' ? (stopDirections.get(stopCode) ?? null) : null,
      },
      raw: { guzergahkodu: field(row.guzergahkodu), yon: field(row.yon) },
    });
  }
  for (const { vehicle, raw } of latest.values()) {
    const age = now - vehicle.time;
    if (!Number.isFinite(age) || age < 0 || age > maxAgeMs) stale++;
    else if (accept ? !accept(vehicle, raw) : !inCorridor(vehicle.point)) outside++;
    else vehicles.push(vehicle);
  }
  return { vehicles, stale, outside };
}
