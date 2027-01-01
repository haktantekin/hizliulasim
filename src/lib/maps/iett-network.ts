import type { IettNetwork } from '../iett-static/network.ts';
import type { Plan } from '../../app/harita/ortakoy/service-route.ts';
import type { BoardLine } from '../../app/harita/ortakoy/stop-board.ts';

// The archive also contains split rings and the hospital variant. Do not
// collapse these into one headsign when the public feed only gives one leg.
function canReplace(network: IettNetwork, code: string) {
  if (code === '19V' || code === '19V-1') return false;
  return network.lines.get(code)?.paths.every(({ codes }) =>
    network.stops.get(codes[0])!.SDURAKADI !== network.stops.get(codes.at(-1)!)!.SDURAKADI);
}

export function mapPlans(network: IettNetwork, lineCode: string): Plan[] | undefined {
  if (!canReplace(network, lineCode)) return;
  return network.lines.get(lineCode)!.paths.map(path => ({
    lineCode, way: path.direction, direction: path.headsign, current: true,
    stops: path.codes.map(code => {
      const stop = network.stops.get(code)!;
      return { code, name: stop.SDURAKADI, point: [stop.XKOORDINATI, stop.YKOORDINATI] };
    }),
  }));
}

const prefixes = new WeakMap<IettNetwork, Map<string, string[]>>();
const collator = new Intl.Collator('tr', { numeric: true });

export function mapBoard(network: IettNetwork, prefix: string, archive: Record<string, BoardLine[]>) {
  let index = prefixes.get(network);
  if (!index) {
    index = new Map();
    for (const code of network.passing.keys()) {
      const key = code.slice(0, -2) || '0';
      const entries = index.get(key) ?? [];
      entries.push(code);
      index.set(key, entries);
    }
    prefixes.set(network, index);
  }
  const board: Record<string, BoardLine[]> = {};
  for (const code of new Set([...Object.keys(archive), ...(index.get(prefix) ?? [])])) {
    const lines = (archive[code] ?? []).filter(row => !canReplace(network, row.lineCode));
    for (const { hatKodu: lineCode, yon } of network.passing.get(code) ?? []) {
      if (!canReplace(network, lineCode)) continue;
      const path = network.lines.get(lineCode)!.paths.find(p => p.direction === yon)!;
      if (!lines.some(row => row.lineCode === lineCode && row.way === path.direction)) {
        lines.push({ lineCode, direction: path.headsign, way: path.direction });
      }
    }
    board[code] = lines.sort((a,b) => collator.compare(a.lineCode, b.lineCode) || collator.compare(a.direction, b.direction));
  }
  return board;
}
