import { JWT } from 'google-auth-library';

const ANALYTICS_DATA_URL = 'https://analyticsdata.googleapis.com/v1beta/properties';
const ANALYTICS_READ_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const REQUEST_TIMEOUT_MS = 5_000;
const REALTIME_MINUTES = 30;

interface Ga4Config {
  propertyId: string;
  credentialsJson: string;
  fetchImpl: typeof fetch;
  getAccessToken?: () => Promise<string | null>;
}

export class InvalidGa4Response extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseCredentials(json: string) {
  try {
    const value: unknown = JSON.parse(json);
    if (!isRecord(value) || value.type !== 'service_account') return null;
    const email = typeof value.client_email === 'string' ? value.client_email.trim() : '';
    const key = typeof value.private_key === 'string' ? value.private_key.trim() : '';
    return email && key ? { email, key } : null;
  } catch {
    return null;
  }
}

function hasSingleHeader(value: unknown, name: string): boolean {
  return Array.isArray(value) && value.length === 1
    && isRecord(value[0]) && value[0].name === name;
}

function getRows(result: unknown, metric: 'activeUsers' | 'totalUsers', dimension?: 'minutesAgo') {
  if (!isRecord(result) || !hasSingleHeader(result.metricHeaders, metric)) throw new InvalidGa4Response();
  const dimensionHeaders = result.dimensionHeaders;
  if (dimension ? !hasSingleHeader(dimensionHeaders, dimension)
    : dimensionHeaders !== undefined && (!Array.isArray(dimensionHeaders) || dimensionHeaders.length > 0)) {
    throw new InvalidGa4Response();
  }

  const rows = result.rows === undefined ? [] : result.rows;
  const rowCount = result.rowCount;
  if (!Array.isArray(rows) || !rows.every(isRecord)
    || (rowCount !== undefined && rowCount !== rows.length)) throw new InvalidGa4Response();
  return rows;
}

function getSingleValue(values: unknown): string {
  if (!Array.isArray(values) || values.length !== 1 || !isRecord(values[0]) || typeof values[0].value !== 'string') {
    throw new InvalidGa4Response();
  }
  return values[0].value;
}

function getUserCount(row: Record<string, unknown>): number {
  const value = getSingleValue(row.metricValues);
  const count = Number(value);
  if (!/^\d+$/u.test(value) || !Number.isSafeInteger(count)) throw new InvalidGa4Response();
  return count;
}

function getTotal(result: unknown, metric: 'activeUsers' | 'totalUsers'): number {
  const rows = getRows(result, metric);
  if (rows.length > 1) throw new InvalidGa4Response();
  return rows.length ? getUserCount(rows[0]) : 0;
}

function getMinutes(result: unknown): number[] {
  const counts = new Map<number, number>();
  for (const row of getRows(result, 'activeUsers', 'minutesAgo')) {
    const value = getSingleValue(row.dimensionValues);
    const minute = Number(value);
    if (!/^\d{1,2}$/u.test(value) || minute >= REALTIME_MINUTES || counts.has(minute)) {
      throw new InvalidGa4Response();
    }
    counts.set(minute, getUserCount(row));
  }

  // GA4 indexes from the current minute. The chart starts at the oldest minute.
  return Array.from({ length: REALTIME_MINUTES }, (_, index) => counts.get(REALTIME_MINUTES - 1 - index) ?? 0);
}

export function createGa4Reader({ propertyId, credentialsJson, fetchImpl, getAccessToken }: Ga4Config) {
  const property = propertyId.trim();
  const credentials = parseCredentials(credentialsJson);
  if (!/^[1-9]\d*$/u.test(property) || !credentials) return null;

  const jwt = new JWT({
    ...credentials,
    scopes: [ANALYTICS_READ_SCOPE],
    transporterOptions: { timeout: REQUEST_TIMEOUT_MS },
  });
  const auth = getAccessToken ?? (async () => (await jwt.getAccessToken()).token ?? null);

  return async (report: 'history' | 'realtime') => {
    const token = await auth();
    if (!token) throw new Error();

    async function run(method: 'runReport' | 'runRealtimeReport', body: object): Promise<unknown> {
      const response = await fetchImpl(`${ANALYTICS_DATA_URL}/${property}:${method}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error();

      try {
        return await response.json();
      } catch {
        throw new InvalidGa4Response();
      }
    }

    if (report === 'history') {
      const [week, month] = await Promise.all([7, 30].map((days) => run('runReport', {
        metrics: [{ name: 'totalUsers' }],
        dateRanges: [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }],
        limit: '1',
      })));
      return { users7d: getTotal(week, 'totalUsers'), users30d: getTotal(month, 'totalUsers') };
    }

    const request = {
      metrics: [{ name: 'activeUsers' }],
      minuteRanges: [{ startMinutesAgo: REALTIME_MINUTES - 1, endMinutesAgo: 0 }],
    };
    const [aggregate, series] = await Promise.all([
      run('runRealtimeReport', { ...request, limit: '1' }),
      run('runRealtimeReport', { ...request, dimensions: [{ name: 'minutesAgo' }], limit: String(REALTIME_MINUTES) }),
    ]);
    return { activeUsers: getTotal(aggregate, 'activeUsers'), minutes: getMinutes(series) };
  };
}
