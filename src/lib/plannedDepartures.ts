import { formatIstanbulTimeInput } from './transit/planner-time.ts';

const days = ['P', 'C', 'C', 'C', 'C', 'C', 'I'] as const;

export function serviceClock(now: number) {
  const [date, time] = formatIstanbulTimeInput(now).split('T');
  const weekDay = new Date(date + 'T00:00:00Z').getUTCDay();
  return {
    date,
    day: days[weekDay],
    previousDay: days[(weekDay + 6) % 7],
    minute: Number(time.slice(0, 2)) * 60 + Number(time.slice(3)),
  };
}

function parseMinutes(value: string) {
  const parts = /^([01]?\d|2\d|3\d|4[0-7])[:.]([0-5]\d)$/.exec(value.trim());
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : NaN;
}

// Civil day only. An extended departure such as 25:10 belongs to the next civil day.
export function plannedTimes(times: readonly string[], previous: readonly string[] = []) {
  const minutes = [...times.map(parseMinutes).filter(m => m < 1440),
    ...previous.map(parseMinutes).filter(m => m >= 1440).map(m => m - 1440)];
  return [...new Set(minutes)].sort((a, b) => a - b).map(minute => ({
    minute, time: String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0'),
  }));
}

export function upcoming(times: ReturnType<typeof plannedTimes>, minute: number) {
  return times.filter(row => row.minute >= minute).slice(0, 3);
}
