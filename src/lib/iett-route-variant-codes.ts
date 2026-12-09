export const iettHospitalVariantCode = '19V-1';
export const iettHospitalVariantParentCode = '19V';
export type IettRouteDirection = 'D' | 'G';

export function getIettDirectionLabel(direction: string) {
  return direction === 'D' ? 'Gidiş' : direction === 'G' ? 'Dönüş' : direction;
}

export function isIettRouteDirection(value: unknown): value is IettRouteDirection {
  return value === 'D' || value === 'G';
}

export function buildIettLineContextHref(code: string, selection: { direction?: string; stopCode?: string; patternId?: string } = {}) {
  const path = `/otobus-hatlari/${encodeURIComponent(code.toLowerCase())}`;
  const params = new URLSearchParams();
  if (isIettRouteDirection(selection.direction)) params.set('yon', selection.direction);
  if (selection.stopCode && /^\d{1,12}$/u.test(selection.stopCode)) params.set('durak', selection.stopCode);
  if (selection.patternId && /^[a-f\d]{64}$/u.test(selection.patternId)) params.set('varyant', selection.patternId);
  return params.size ? `${path}?${params}` : path;
}

// İETT identifies the hospital service as 19V-1. The published GTFS packages it
// under 19V with these two directed patterns and the matching hospital stops.
const hospitalPatternIds: ReadonlySet<string> = new Set([
  'cf94af85b7c945b6861a1d8e1dbde1bdfb08ee40b32cc6f20a52118b0e2e91f7',
  '4d1e1c49f893eca2572dd543437c42b2374166712a5318fae76c6dcfea35c286',
]);

export function getIettServiceDisplayCode(baseCode: string, patternId: string): string {
  return baseCode === iettHospitalVariantParentCode && hospitalPatternIds.has(patternId)
    ? iettHospitalVariantCode : baseCode;
}
