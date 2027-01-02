import type { FeatureCollection, LineString } from 'geojson';
import { paintedSegments, type TransitMapModel } from '@/lib/transit/map-model';
import { getTransitPathStyle } from '@/lib/transit/map-style';

type RouteProperties = {
  color: string;
  pattern: 'solid' | 'dashed' | 'dotted';
  highlighted: boolean;
  casingWidth: number;
  casingOpacity: number;
  routeWidth: number;
  routeOpacity: number;
};

export function longitudeLatitude([latitude, longitude]: readonly [number, number]): [number, number] {
  return [longitude, latitude];
}

export function routeFeatures(
  model: TransitMapModel | null,
): FeatureCollection<LineString, RouteProperties> {
  const segments = model ? paintedSegments(model) : [];
  const hasActiveSegment = segments.some(({ highlighted }) => highlighted);
  return {
    type: 'FeatureCollection',
    features: segments
      .filter(({ coordinates }) => coordinates.length >= 2)
      .map((segment) => {
        const { color, coordinates, dashed, dotted, highlighted } = segment;
        const { casing, route } = getTransitPathStyle({
          size: 'full',
          dashed,
          dotted,
          highlighted,
          dimmed: hasActiveSegment && !highlighted,
        });
        return {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: coordinates.map(longitudeLatitude) },
          properties: {
            color,
            pattern: dotted ? 'dotted' : dashed ? 'dashed' : 'solid',
            highlighted,
            casingWidth: casing.weight,
            casingOpacity: casing.opacity,
            routeWidth: route.weight,
            routeOpacity: route.opacity,
          },
        };
      }),
  };
}
