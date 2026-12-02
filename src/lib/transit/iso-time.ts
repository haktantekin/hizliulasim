export const MAX_ROUTE_DEPARTURE_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;

const datePattern = /^\d{4}-\d{2}-\d{2}$/u;
const instantPattern = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u;

export function isServiceDate(value: unknown): value is string {
  if (typeof value !== 'string' || !datePattern.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseInstant(value: unknown): number {
  if (typeof value !== 'string') return NaN;
  const match = instantPattern.exec(value);
  return match && isServiceDate(match[1]) ? Date.parse(value) : NaN;
}
