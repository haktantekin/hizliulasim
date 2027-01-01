import type { NearbyDeparturesStop } from './nearby-departures-contract.ts';

export function directionKey(direction: string) {
  return direction.trim().toLocaleLowerCase('tr-TR').replace(/ı/gu, 'i')
    .normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function directionLabel(value: string) {
  return value.trim().toLocaleLowerCase('tr-TR').replace(/(^|\s)\p{L}/gu, letter => letter.toLocaleUpperCase('tr-TR'));
}

export function availableDirections(names: string[]) {
  const choices = new Map<string, string>();
  for (const name of names) {
    const key = directionKey(name);
    if (key && key !== 'yon bilgisi yok' && !choices.has(key)) choices.set(key, directionLabel(name));
  }
  return [...choices.values()].sort((a, b) => a.localeCompare(b, 'tr'));
}

export function matchingDepartures<T extends { direction: string }>(rows: T[], direction: string) {
  const key = directionKey(direction);
  return key ? rows.filter(row => directionKey(row.direction) === key) : rows;
}

export function boardForDirection(stop: NearbyDeparturesStop, direction: string, lineCode?: string): NearbyDeparturesStop {
  if (!direction) return { ...stop, departures: stop.departures.slice(0, 4) };
  const departures = matchingDepartures(stop.departures, direction).filter(row => !lineCode || row.lineCode === lineCode);
  // General notices specify an origin, not a headsign. Only attribute a notice to a
  // specific direction when the timetable confirmed cancellation of that trip.
  const cancellations = stop.cancellations?.filter(notice => departures.some(row =>
    row.cancelled && row.lineCode === notice.lineCode
      && (row.plannedOrigin?.departureAt ?? row.departureAt).slice(0, 16) === notice.scheduledAt.slice(0, 16)));
  return { ...stop, departures, cancellations };
}
