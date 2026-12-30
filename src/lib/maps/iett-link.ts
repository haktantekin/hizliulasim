import type { Plan, Selection } from '../../app/harita/ortakoy/service-route.ts';
import type { Point } from '../../app/harita/ortakoy/engine-types.ts';
import { buildIettLineContextHref, iettHospitalVariantCode, iettHospitalVariantParentCode } from '../iett-route-variant-codes.ts';

export type InitialService = Selection & { center: Point };

export function routeFileCode(line: string) {
  if (!/^[A-Z0-9-]{1,16}$/.test(line)) return null;
  return line === iettHospitalVariantCode ? iettHospitalVariantParentCode : line;
}

// Resolve against the map's own snapshot, including the two halves of ring lines.
export function resolveLineLink(query: URLSearchParams, plans: Plan[]): InitialService | undefined {
  const line = query.get('hat')?.toUpperCase();
  const way = query.get('yon');
  const code = query.get('durak');
  const pattern = query.get('varyant');
  const plan = plans.find(p => p.lineCode === line && p.stops.length >= 2
    && (way === null || p.way === way)
    && (pattern === null || p.pattern === pattern)
    && (code === null || p.stops.some(stop => stop.code === code)));
  if (!plan) return;
  const stop = code ? plan.stops.find(s => s.code === code) : plan.stops[0];
  if (!stop) return;
  const { lineCode, direction, way: directionCode, pattern: patternId } = plan;
  return {
    lineCode, direction, way: directionCode, pattern: patternId,
    name: stop.name, code: stop.code, center: stop.point,
    href: buildIettLineContextHref(lineCode, { direction: directionCode, stopCode: code ?? undefined, patternId }),
  };
}
