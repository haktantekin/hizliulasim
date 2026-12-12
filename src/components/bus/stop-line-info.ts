import type { IETTDurakDetay, IETTPlanlananSefer } from '../../types/iett.ts';
import { haversineDistanceMeters } from '../../lib/transit/distance.ts';
import { repairTurkishMojibake } from '../../lib/textEncoding.ts';
import { buildDurakSlug } from '../../lib/slugify.ts';
import { iettHospitalVariantParentCode } from '../../lib/iett-route-variant-codes.ts';

type StopRef = { name: string; code: string; href: string };
export type PassingLine = {
  hatKodu: string; hatAdi: string; yon: string; sirano: number; patternId?: string;
};
export type StopLineInfo = {
  terminal: string;
  atEnd: boolean;
  previous?: StopRef;
  next?: StopRef;
  opposite?: StopRef & { terminal: string };
  departures: { day: string; first: string; last: string }[];
};
type StopRow = Pick<IETTDurakDetay, 'YON' | 'SIRANO' | 'DURAKKODU' | 'DURAKADI' | 'YON_ADI' | 'XKOORDINATI' | 'YKOORDINATI'>;
type Window = { direction: string; destination: string; pattern: string; day: string; first: string; last: string };
export type LineSummary = { stops: StopRow[]; windows: Window[] };
export type DirectedPattern = { id: string; displayCode: string; direction: string; stops: StopRow[] };

const days = [['C', 'Hafta içi'], ['I', 'Cumartesi'], ['P', 'Pazar']] as const;
const clean = (value: string) => repairTurkishMojibake(value).trim();
const key = (value: string) => clean(value).toLocaleUpperCase('tr-TR').replace(/\s+/gu, ' ');

export function stopLineKey(line: PassingLine) {
  return [line.hatKodu, line.yon, line.sirano, line.patternId ?? ''].join(':');
}

// The timetable contains origin departures, never estimated arrivals at an intermediate stop.
// Collapse by service and headsign before caching. Preserve service-day times above 24:00.
export function summarizeLine(code: string, stops: IETTDurakDetay[], schedules: IETTPlanlananSefer[]): LineSummary {
  const windows = new Map<string, Window>();
  for (const row of schedules) {
    if (row.SHATKODU !== code || !/^(?:[0-6]\d|7[01]):[0-5]\d$/.test(row.DT)) continue;
    const destination = key(row.GUZERGAH_ISARETI ?? '');
    const id = JSON.stringify([row.SYON, row.SGUNTIPI, row.SGUZERAH, destination]);
    const item = windows.get(id);
    if (!item) {
      windows.set(id, { direction: row.SYON, day: row.SGUNTIPI, pattern: row.SGUZERAH,
        destination, first: row.DT, last: row.DT });
    } else {
      if (row.DT < item.first) item.first = row.DT;
      if (row.DT > item.last) item.last = row.DT;
    }
  }
  return {
    stops: stops.filter(s => s.HATKODU === code).map(
      ({ YON, SIRANO, DURAKKODU, DURAKADI, YON_ADI, XKOORDINATI, YKOORDINATI }) =>
        ({ YON, SIRANO, DURAKKODU, DURAKADI, YON_ADI, XKOORDINATI, YKOORDINATI })),
    windows: Array.from(windows.values()),
  };
}

export function serviceClock(time: string) {
  const hours = Number(time.slice(0, 2));
  if (hours < 24) return time;
  return String(hours % 24).padStart(2, '0') + time.slice(2) + ' (+' + Math.floor(hours / 24) + ' gün)';
}

function stopRef(row: StopRow): StopRef {
  const name = clean(row.DURAKADI);
  return { name, code: row.DURAKKODU, href: '/otobus-duraklari/' + buildDurakSlug(name, row.DURAKKODU) };
}

function oppositeStop(current: StopRow, all: StopRow[]) {
  // A name match alone cannot tell which platform a passenger needs.
  if (all.some(row => row.YON !== current.YON && row.DURAKKODU === current.DURAKKODU)) return;
  const choices = all.filter(row => row.YON !== current.YON && row.DURAKKODU !== current.DURAKKODU
    && key(row.DURAKADI) === key(current.DURAKADI) && key(row.YON_ADI) !== key(current.YON_ADI)
    && haversineDistanceMeters([current.YKOORDINATI, current.XKOORDINATI], [row.YKOORDINATI, row.XKOORDINATI]) <= 150);
  if (choices.length !== 1) return;
  return { ...stopRef(choices[0]), terminal: clean(choices[0].YON_ADI) };
}

export function describeStopLine(stopCode: string, line: PassingLine, summary: LineSummary,
  patterns: readonly DirectedPattern[] = []): StopLineInfo | undefined {
  const variant = line.patternId
    ? patterns.find(p => p.id === line.patternId && p.direction === line.yon && p.displayCode === line.hatKodu)
    : undefined;
  if ((line.patternId || line.hatKodu === iettHospitalVariantParentCode) && !variant) return;
  const rows = variant?.stops ?? summary.stops;
  const forward = rows.filter(s => s.YON === line.yon);
  const byOrder = new Map(forward.map(s => [s.SIRANO, s]));
  const current = byOrder.get(line.sirano);
  if (!current || current.DURAKKODU !== stopCode || byOrder.size !== forward.length) return;
  const neighbor = (offset: number) => {
    const row = byOrder.get(line.sirano + offset);
    return row && row.DURAKKODU !== stopCode ? stopRef(row) : undefined;
  };
  const terminal = clean(current.YON_ADI);
  const windows = summary.windows.filter(w => w.direction === line.yon
    && (variant ? w.pattern === variant.id : w.destination === key(terminal)));
  const departures = days.flatMap(([type, day]) => {
    const times = windows.filter(w => w.day === type).flatMap(w => [w.first, w.last]).sort();
    return times.length ? [{ day, first: serviceClock(times[0]), last: serviceClock(times[times.length - 1]) }] : [];
  });
  const oppositeRows = variant ? patterns.filter(p => p.displayCode === line.hatKodu && p.direction !== line.yon
    && summary.windows.some(w => w.pattern === p.id && w.direction === p.direction)).flatMap(p => p.stops) : rows;
  const atEnd = !forward.some(s => s.SIRANO > line.sirano) && key(current.DURAKADI) === key(terminal);
  return { terminal, atEnd, previous: neighbor(-1), next: neighbor(1), opposite: oppositeStop(current, oppositeRows), departures };
}
