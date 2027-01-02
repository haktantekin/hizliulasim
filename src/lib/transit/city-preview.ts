import shapes from '../../data/transit/city-shapes.json' with { type: 'json' };
import type { Coordinate, TransitItinerary, TransitMode } from './contracts.ts';
import { haversineDistanceMeters as distance } from './distance.ts';
import { buildWalkingEndpointMapModel, getBounds, type TransitMapModel } from './map-model.ts';
import { getModePresentation } from './presentation.ts';
import type { PlannerLocation } from './share-url.ts';

type Line = { relation: number; code: string; mode: TransitMode; stops: [string, number][]; path: Coordinate[] };
type Ride = { line: Line; from: number; to: number };
type Option = { rides: Ride[]; approach: number };
export type CityPreview = {
  model: TransitMapModel;
  legs: { line: string; board: string; alight: string; color: string }[];
};

const lines = (shapes.routes as Line[]).flatMap(line => {
  if (line.mode !== 'ferry') return [line];
  // The OSM pier-to-pier relation is bidirectional. Road and rail tracks are directional.
  const stops = line.stops.map<[string, number]>(([name, offset]) => [name, line.path.length - 1 - offset]);
  return [line, { ...line, stops: stops.reverse(), path: [...line.path].reverse() }];
});

function position(line: Line, stop: number) {
  return line.path[line.stops[stop][1]];
}

function nearest(line: Line, point: Coordinate) {
  let metres = Infinity;
  let index = -1;
  line.stops.forEach((_, stop) => {
    const value = distance(point, position(line, stop));
    if (value < metres) { metres = value; index = stop; }
  });
  return { metres, index };
}

// Build candidates solely from the passenger's endpoints and the local OSM
// snapshot. This is a map preview, never a departure, ETA or navigable walk.
function localOptions(origin: Coordinate, destination: Coordinate) {
  const options: Option[] = [];
  const exits = new Map(lines.map(line => [line, nearest(line, destination)]));
  function visit(line: Line, from: number, previous: Ride[], approach: number) {
    const exit = exits.get(line)!;
    if (exit.metres <= 800 && exit.index > from) {
      options.push({ rides: [...previous, { line, from, to: exit.index }], approach: approach + exit.metres });
    }
    if (previous.length >= 2) return;
    for (const next of lines) {
      if (next.code === line.code || previous.some(ride => ride.line.code === next.code)) continue;
      for (let to = from + 1; to < line.stops.length; to++) {
        // A surface bus stop can have a different name from the rail station.
        // This link stays dashed, even for interchange stops with the same name.
        const busRail = (line.mode === 'bus' && next.mode === 'rail') || (line.mode === 'rail' && next.mode === 'bus');
        const transfer = busRail ? nearest(next, position(line, to)).index
          : next.stops.findIndex(([name]) => name === line.stops[to][0]);
        if (transfer < 0 || transfer === next.stops.length - 1) continue;
        const gap = distance(position(line, to), position(next, transfer));
        if (gap <= (busRail ? 500 : 400)) visit(next, transfer, [...previous, { line, from, to }], approach + gap);
      }
    }
  }
  for (const line of lines) {
    const start = nearest(line, origin);
    if (start.metres <= 800) visit(line, start.index, [], start.metres);
  }
  return options.sort((a, b) => a.approach - b.approach);
}

function project(origin: PlannerLocation, destination: PlannerLocation, rides: Ride[]): CityPreview {
  const model = buildWalkingEndpointMapModel(origin, destination);
  let last = model.markers[0].coordinate;
  function connect(point: Coordinate) {
    if (distance(last, point) < 1) return;
    model.segments.push({ mode: 'walking', coordinates: [last, point], color: getModePresentation('walking').color,
      dashed: true, highlighted: false });
    model.hasApproximateGeometry = true;
  }
  const legs = rides.map(({ line, from, to }) => {
    const [board, start] = line.stops[from];
    const [alight, end] = line.stops[to];
    const color = getModePresentation(line.mode).color;
    const label = line.code === 'B1' ? 'B1 Marmaray' : line.code;
    connect(line.path[start]);
    model.segments.push({ mode: line.mode, coordinates: line.path.slice(start, end + 1),
      color, dashed: false, highlighted: false });
    last = line.path[end];
    model.markers.push(
      { coordinate: line.path[start], highlighted: false,
        points: [{ role: 'board', name: board, action: 'Biniş', mode: line.mode, lineCode: label }] },
      { coordinate: last, highlighted: false,
        points: [{ role: 'alight', name: alight, action: 'İniş', mode: line.mode, lineCode: label }] },
    );
    return { line: label, board, alight, color };
  });
  connect(model.markers[1].coordinate);
  model.bounds = getBounds(model.segments, model.markers.map(marker => marker.coordinate));
  return { model, legs };
}

export function matchingCityPreview(origin: PlannerLocation, destination: PlannerLocation,
  selected: TransitItinerary): CityPreview | null {
  const options = localOptions([origin.latitude, origin.longitude], [destination.latitude, destination.longitude]);
  // A match is only a guard against switching the passenger to a different
  // line. No provider paths, stops, times or fares are used in the local model.
  const choice = selected.steps.filter(step => step.kind === 'ride');
  const option = options.find(({ rides }) => rides.length === choice.length && rides.every(({ line, from, to }, i) => {
    const step = choice[i];
    if (step.mode !== line.mode) return false;
    if (line.mode === 'ferry') return step.operator?.toLowerCase() === 'turyol'
      && step.board.name === line.stops[from][0] && step.alight.name === line.stops[to][0];
    return step.lineCode.split(' (')[0].trim().toUpperCase() === line.code;
  }));
  return option ? project(origin, destination, option.rides) : null;
}
