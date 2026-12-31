import type { MetroLine, MetroStation } from '../types/metro.ts';

export function initialMetroRoute(code: string, snapshot: { lines: MetroLine[]; stations: MetroStation[] }) {
  const line = snapshot.lines.find(item => item.Name === code);
  if (!line) return;
  const stations = snapshot.stations.filter(item => item.LineId === line.Id)
    .sort((a, b) => a.Order - b.Order);
  if (!stations.length) return;
  return { line, stations };
}

export function metroLinePath(code: string): string {
  return `/rayli-sistemler/${code.toUpperCase()}`;
}

export function buildMetroDetailHeadings(code: string) {
  const lineCode = code.toUpperCase();
  if (!/^M\d+[A-Z]*$/.test(lineCode)) return null;

  const metro = `İstanbul ${lineCode} Metro`;
  const line = `${metro} Hattı`;

  return {
    line,
    schedule: `${metro} Saatleri`,
    route: `${metro} Güzergahı`,
    title: `${line} – Saatleri ve Güzergahı`,
  };
}
