import type { IETTDurak, IETTDurakDetay, IETTHat } from '../../types/iett.ts';
import { normalizeIettStaticCode, type IettStaticDirectory, type IettStaticLine, type IettStaticPassingLine,
  type IettStaticPath, type IettStaticStop } from './contracts.ts';

type Way = 'D' | 'G';
export type NetworkPath = { direction: Way; headsign: string; codes: string[] };
type Line = { code: string; name: string; paths: NetworkPath[] };
type Stop = Pick<IETTDurak, 'SDPICARETNO' | 'SDURAKADI' | 'XKOORDINATI' | 'YKOORDINATI' | 'ILCEADI' | 'DURAKTIPI'>;
export interface NetworkData {
  checkedAt: string;
  lines: Line[];
  stops: Stop[];
}
export interface IettNetwork {
  checkedAt: string;
  lines: Map<string, Line>;
  stops: Map<string, Stop>;
  passing: Map<string, IettStaticPassingLine[]>;
}

// DurakDetay includes discontinued lines. Only admit complete directions of active
// GetHat lines. The public UI and its timetable use GTFS 0=D, 1=G, opposite to SOAP.
export function collectNetwork(hats: IETTHat[], rows: IETTDurakDetay[], checkedAt: string): NetworkData {
  const names = new Map(hats.map(h => [h.SHATKODU, h.SHATADI.trim()]));
  const groups = new Map<string, IETTDurakDetay[]>();
  for (const row of rows) {
    const code = row.HATKODU;
    if (!names.get(code) || normalizeIettStaticCode(code) !== code) continue;
    const group = groups.get(code) ?? [];
    group.push(row);
    groups.set(code, group);
  }
  const lines: Line[] = [];
  const stops = new Map<string, Stop>();
  for (const [code, group] of groups) {
    const paths: NetworkPath[] = [];
    if (group.some(row => row.YON !== 'D' && row.YON !== 'G')) continue;
    for (const direction of ['D', 'G'] as const) {
      const soapDirection = direction === 'D' ? 'G' : 'D';
      const path = group.filter(s => s.YON === soapDirection).sort((a, b) => a.SIRANO - b.SIRANO);
      if (!path.length) continue;
      if (path.length < 2 || path.length > 512 || path.some((s, i) => s.SIRANO !== i + 1
        || !/^\d{1,12}$/u.test(s.DURAKKODU) || !s.DURAKADI.trim() || !s.YON_ADI.trim()
        || s.YON_ADI.trim() !== path[0].YON_ADI.trim()
        || !(s.XKOORDINATI >= 26 && s.XKOORDINATI <= 31 && s.YKOORDINATI >= 39.5 && s.YKOORDINATI <= 42.5))) {
        paths.length = 0;
        break;
      }
      paths.push({ direction, headsign: path[0].YON_ADI.trim(), codes: path.map(s => s.DURAKKODU) });
    }
    if (!paths.length) continue;
    lines.push({ code, name: names.get(code)!, paths });
    for (const row of group) {
      const prev = stops.get(row.DURAKKODU);
      if (prev && (prev.XKOORDINATI !== row.XKOORDINATI || prev.YKOORDINATI !== row.YKOORDINATI)) {
        throw new Error('Conflicting IETT stop coordinates');
      }
      if (!prev) stops.set(row.DURAKKODU, { SDPICARETNO: row.DURAKKODU, SDURAKADI: row.DURAKADI.trim(),
        XKOORDINATI: row.XKOORDINATI, YKOORDINATI: row.YKOORDINATI,
        ILCEADI: row.ILCEADI.trim(), DURAKTIPI: row.DURAKTIPI.trim() });
    }
  }
  return { checkedAt, lines, stops: [...stops.values()] };
}

export function indexNetwork(data: NetworkData): IettNetwork {
  const stops = new Map(data.stops.map(s => [s.SDPICARETNO, s]));
  const lines = new Map(data.lines.map(l => [l.code, l]));
  const passing = new Map<string, IettStaticPassingLine[]>();
  for (const line of data.lines) {
    for (const path of line.paths) {
      path.codes.forEach((code, index) => {
        if (!stops.has(code)) throw new Error('Missing IETT stop');
        const list = passing.get(code) ?? [];
        list.push({ hatKodu: line.code, hatAdi: line.name, yon: path.direction, sirano: index + 1 });
        passing.set(code, list);
      });
    }
  }
  return { checkedAt: data.checkedAt, lines, stops, passing };
}

export function checkCoverage(data: NetworkData, previous?: NetworkData) {
  const count = (value: NetworkData) => value.lines.reduce((n,line) => n + line.paths.length, 0);
  if (data.lines.length < 650 || data.stops.length < 11000 || count(data) < 1250
    || (previous && (data.lines.length < previous.lines.length * 0.95 || data.stops.length < previous.stops.length * 0.95
      || count(data) < count(previous) * 0.95))) throw new Error('Incomplete IETT network');
}

function lineDetails(line: Line): IETTHat {
  return { SHATKODU: line.code, SHATADI: line.name, HAT_UZUNLUGU: 0, SEFER_SURESI: 0, TARIFE: '—' };
}

function stopDetails(stop: Stop, original?: IETTDurak): IETTDurak {
  return { ENGELLIKULLANIMI: '', BOLESSION: '', SPICARETNO: '', AKPICARETNO: '', ...original, ...stop,
    KOORDINAT: 'POINT (' + stop.XKOORDINATI + ' ' + stop.YKOORDINATI + ')' };
}

export function networkLine(network: IettNetwork, code: string, original: IettStaticLine | null): IettStaticLine | null {
  const line = network.lines.get(code);
  if (!line) return original;
  const stops: IETTDurakDetay[] = [];
  const paths: IettStaticPath[] = [];
  for (const { direction, headsign, codes } of line.paths) {
    const previous = original?.stops.filter(s => s.YON === direction);
    const exact = original?.paths?.find(p => p.direction === direction && p.quality === 'exact');
    const coordinates = codes.map((stopCode, i): [number,number] => {
      const s = network.stops.get(stopCode)!;
      stops.push({ HATKODU: code, YON: direction, YON_ADI: headsign, SIRANO: i + 1,
        DURAKKODU: stopCode, DURAKADI: s.SDURAKADI, XKOORDINATI: s.XKOORDINATI, YKOORDINATI: s.YKOORDINATI,
        ILCEADI: s.ILCEADI, DURAKTIPI: s.DURAKTIPI, ISLETMEBOLGE: '', ISLETMEALTBOLGE: '' });
      return [s.YKOORDINATI, s.XKOORDINATI];
    });
    paths.push(exact && previous?.length === codes.length && previous.every((s,i) => s.DURAKKODU === codes[i])
      ? exact : { direction, quality: 'approximate', coordinates });
  }
  return { schemaVersion: 2, generatedAt: original?.generatedAt ?? network.checkedAt,
    line: original?.line ?? lineDetails(line), schedules: original?.schedules ?? [], stops, paths };
}

export function networkStop(network: IettNetwork, code: string, original: IettStaticStop | null): IettStaticStop | null {
  const current = network.stops.get(code);
  if (!current && !original) return null;
  // Reverse index is replaced for the same lines, including stops they no longer serve.
  const kept = original?.lines.filter(row => !network.lines.has(row.hatKodu)) ?? [];
  return { schemaVersion: 2, generatedAt: network.checkedAt,
    stop: current ? stopDetails(current, original?.stop) : original!.stop,
    lines: [...kept, ...(network.passing.get(code) ?? [])] };
}

const directories = new WeakMap<IettNetwork, WeakMap<IettStaticDirectory, IettStaticDirectory>>();
export function networkDirectory(network: IettNetwork, original: IettStaticDirectory): IettStaticDirectory {
  const cache = directories.get(network) ?? new WeakMap<IettStaticDirectory, IettStaticDirectory>();
  const cached = cache.get(original);
  if (cached) return cached;
  const lines = new Map(original.lines.map(l => [l.SHATKODU, l]));
  for (const [code, line] of network.lines) if (!lines.has(code)) lines.set(code, lineDetails(line));
  const stops = new Map(original.stops.map(s => [s.SDPICARETNO, s]));
  for (const [code, stop] of network.stops) stops.set(code, stopDetails(stop, stops.get(code)));
  const result = { ...original, lines: [...lines.values()], stops: [...stops.values()],
    stopsWithoutPlannedLines: original.stopsWithoutPlannedLines?.filter(code => !network.passing.has(code)) };
  cache.set(original, result);
  directories.set(network, cache);
  return result;
}
