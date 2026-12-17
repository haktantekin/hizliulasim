import type { EshotDirection } from '../../../../lib/eshotBus.ts';

// Service dates are validated ISO dates in the ESHOT snapshot. Keep empty days selectable,
// but never label another date's departures as today's.
export function izmirSchedule(directions: readonly EshotDirection[], today: string) {
  const dates = new Set([today]);
  for (const direction of directions) {
    for (const date of Object.keys(direction.departures)) {
      if (date >= today) dates.add(date);
    }
  }
  const options = [...dates].sort();
  for (const date of options) {
    const first = directions.find(direction => direction.departures[date]?.length);
    if (first) return { options, date, directionId: first.id };
  }
  return { options, date: today, directionId: directions[0]?.id ?? '' };
}

export function formatDeparture(value: string) {
  const [hours, minutes] = value.split(':');
  const hour = Number(hours);
  const clock = `${String(hour % 24).padStart(2, '0')}:${minutes}`;
  const dayOffset = Math.floor(hour / 24);
  return dayOffset ? `${clock} (+${dayOffset} gün)` : clock;
}

// Read the same GTFS direction on the preceding service date, never the previous
// populated date. The display component only carries 24:00+ departures forward.
export function priorServiceTimes(direction: EshotDirection | undefined, date: string) {
  const previous = new Date(date + 'T00:00:00Z');
  previous.setUTCDate(previous.getUTCDate() - 1);
  return direction?.departures[previous.toISOString().slice(0, 10)] ?? [];
}
