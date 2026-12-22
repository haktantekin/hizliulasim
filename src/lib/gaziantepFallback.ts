import index from '../data/gaziantep-index.json' with { type: 'json' };
import data from '../data/gaziantep-routes.json' with { type: 'json' };
import type { GaziantepDirection } from './gaziantep.ts';

type Variant = { direction: string; shape: string; stops: string[]; week: string[][] };
const routes = data as unknown as {
  stops: Record<string, [string, number, number]>;
  paths: Record<string, [number, number][]>;
  details: Record<string, Variant[]>;
};

export function getBundledGaziantepLine(code: string) {
  const key = code.toLowerCase();
  const line = index.lines.find((l) => l.code.toLowerCase() === key);
  if (!line) return null;
  const directions: GaziantepDirection[] = routes.details[key].map((v) => ({
    week: v.week.map((day) => [...new Set(day)]),
    shape: routes.paths[v.shape],
    stops: v.stops.map((code, i) => {
      const [name, latitude, longitude] = routes.stops[code];
      return { name, code, latitude, longitude, order: i + 1 };
    }),
  }));
  return { ...line, directions, sourceUpdatedAt: index.date };
}
