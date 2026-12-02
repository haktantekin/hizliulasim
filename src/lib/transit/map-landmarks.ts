import type { Coordinate } from './contracts.ts';
import type { TransitMapModel } from './map-model.ts';
import type { TransitMapPoint } from './points.ts';

const radians = Math.PI / 180;
const metersPerDegree = 6_371_000 * radians;
const corridorMeters = 350;
const labelSpacingMeters = 300;
const endpointToleranceMeters = 20;
const labelLimit = 10;

type Edge = readonly [Coordinate, Coordinate];
type Landmark = { point: TransitMapPoint; label: string };

function validCoordinate(latitude: number, longitude: number) {
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

function shortLabel(title: string) {
  const name = title.trim().replace(/\s+/gu, ' ');
  const suffix = name.toLocaleLowerCase('tr').search(/(?:^|\s)(?:nasıl gidilir|nerede|ulaşım rehberi)\b/u);
  return suffix < 0 ? name : name.slice(0, suffix)
    .replace(/[\s?:–—-]+$/u, '')
    .replace(/[’'][yn]?[ae]$/iu, '');
}

function squaredDistanceToEdge({ latitude, longitude }: TransitMapPoint, longitudeMeters: number, [start, end]: Edge) {
  // A local meter projection is sufficient for a short corridor around a city route.
  const x = (start[1] - longitude) * longitudeMeters;
  const y = (start[0] - latitude) * metersPerDegree;
  const dx = (end[1] - start[1]) * longitudeMeters;
  const dy = (end[0] - start[0]) * metersPerDegree;
  const lengthSquared = dx ** 2 + dy ** 2;
  const along = lengthSquared ? Math.max(0, Math.min(1, -(x * dx + y * dy) / lengthSquared)) : 0;
  return (x + along * dx) ** 2 + (y + along * dy) ** 2;
}

export function selectTransitRouteLandmarks(
  points: readonly TransitMapPoint[],
  model: Pick<TransitMapModel, 'segments'> | null,
): Landmark[] {
  if (!model || !points.length) return [];
  const highlighted = model.segments.find(({ highlighted }) => highlighted);
  const segments = highlighted ? [highlighted] : model.segments;
  const edges: Edge[] = [];
  for (const { coordinates } of segments) {
    for (let index = 1; index < coordinates.length; index++) {
      const start = coordinates[index - 1];
      const end = coordinates[index];
      if (validCoordinate(...start) && validCoordinate(...end)) edges.push([start, end]);
    }
  }
  const endpoint = edges.at(-1)?.[1];
  if (!endpoint) return [];

  const candidates = points.flatMap((point) => {
    if (!validCoordinate(point.latitude, point.longitude)) return [];
    const label = shortLabel(point.name);
    if (!label) return [];
    const longitudeMeters = metersPerDegree * Math.cos(point.latitude * radians);
    let distance = Infinity;
    for (const edge of edges) distance = Math.min(distance, squaredDistanceToEdge(point, longitudeMeters, edge));
    if (distance > corridorMeters ** 2) return [];
    const endpointDistance = ((endpoint[0] - point.latitude) * metersPerDegree) ** 2
      + ((endpoint[1] - point.longitude) * longitudeMeters) ** 2;
    return [{
      point, label, longitudeMeters, distance: Math.round(Math.sqrt(distance)),
      // A guide at the end of the displayed route takes priority over nearby labels.
      endpointRank: Math.min(endpointDistance, endpointToleranceMeters ** 2),
    }];
  }).sort((a, b) => a.endpointRank - b.endpointRank || a.distance - b.distance || a.point.id.localeCompare(b.point.id));

  const selected: Landmark[] = [];
  const names = new Set<string>();
  for (const { point, label, longitudeMeters } of candidates) {
    const name = label.toLocaleLowerCase('tr');
    if (names.has(name) || selected.some(({ point: other }) => (
      ((point.latitude - other.latitude) * metersPerDegree) ** 2
      + ((point.longitude - other.longitude) * longitudeMeters) ** 2 < labelSpacingMeters ** 2
    ))) continue;
    selected.push({ point, label });
    names.add(name);
    if (selected.length === labelLimit) break;
  }
  return selected;
}
