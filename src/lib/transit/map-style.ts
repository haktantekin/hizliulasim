export const TRANSIT_BASEMAP_OPACITY = 0.42;

type TransitPathStyleInput = {
  size: 'compact' | 'full';
  dashed: boolean;
  dotted?: boolean;
  highlighted: boolean;
  dimmed: boolean;
};

type PathLineStyle = {
  weight: number;
  opacity: number;
  dashArray?: string;
  lineCap: 'round';
  lineJoin: 'round';
};

export type TransitPathStyle = {
  casing: PathLineStyle & { color: '#ffffff' };
  route: PathLineStyle;
};

/** Keeps route geometry legible over detailed street tiles without hiding geographic context. */
export function getTransitPathStyle({
  size, dashed, dotted, highlighted, dimmed,
}: TransitPathStyleInput): TransitPathStyle {
  if (dotted) {
    // Round caps on a zero-length dash give a chain of circles. Keep halo and
    // fill on the same pixel interval even when the active turn is wider.
    const weight = (size === 'compact' ? 5 : 6) + (highlighted ? 2 : 0);
    const dots = { dashArray: `0 ${weight * 2}`, lineCap: 'round', lineJoin: 'round' } as const;
    return {
      casing: { ...dots, color: '#ffffff', weight: weight * 1.5, opacity: dimmed ? 0.76 : 1 },
      route: { ...dots, weight, opacity: dimmed ? 0.62 : 1 },
    };
  }
  const routeWeight = (size === 'compact' ? 6 : 7) + (highlighted ? 2 : 0);
  const dashArray = dashed ? '14 10' : undefined;
  const lineShape = { ...(dashArray ? { dashArray } : {}), lineCap: 'round' as const, lineJoin: 'round' as const };
  return {
    casing: {
      color: '#ffffff',
      weight: routeWeight + 4,
      opacity: highlighted ? 1 : dimmed ? 0.22 : 0.92,
      ...lineShape,
    },
    route: {
      weight: routeWeight,
      opacity: highlighted ? 1 : dimmed ? 0.3 : 1,
      ...lineShape,
    },
  };
}
