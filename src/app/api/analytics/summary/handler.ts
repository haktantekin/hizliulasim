import { createHmac, timingSafeEqual } from 'node:crypto';
import { getAnonymousAnalyticsSecret } from '../../../../lib/anonymousAnalyticsSecret.ts';
import { createGa4Reader, InvalidGa4Response } from './ga4.ts';

const REPORT_LABEL = 'hizliulasim/analytics/summary/v1';
const REPORT_KEY_HEADER = 'X-Hizliulasim-Analytics-Report-Key';

interface SummaryDependencies {
  secret?: string;
  propertyId?: string;
  credentialsJson?: string;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => Promise<string | null>;
}

function respond(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function createAnalyticsSummaryGet({
  secret = getAnonymousAnalyticsSecret(),
  propertyId = process.env.GA4_PROPERTY_ID || '',
  credentialsJson = process.env.GA4_REPORTING_CREDENTIALS_JSON || '',
  fetchImpl = fetch,
  getAccessToken,
}: SummaryDependencies = {}) {
  const expected = secret ? createHmac('sha256', secret).update(REPORT_LABEL).digest() : null;
  const readReport = createGa4Reader({ propertyId, credentialsJson, fetchImpl, getAccessToken });

  return async function getAnalyticsSummary(request: Request) {
    const key = request.headers.get(REPORT_KEY_HEADER);
    if (!expected || !key || !/^[a-f0-9]{64}$/u.test(key) || !timingSafeEqual(expected, Buffer.from(key, 'hex'))) {
      return respond({ error: 'forbidden' }, 403);
    }

    const params = new URL(request.url).searchParams;
    const report = params.get('report');
    if (params.size !== 1 || (report !== 'history' && report !== 'realtime')) {
      return respond({ error: 'invalid_report' }, 400);
    }

    if (!readReport) return respond({ error: 'ga4_not_configured' }, 503);

    try {
      return respond(await readReport(report));
    } catch (error) {
      return respond({ error: error instanceof InvalidGa4Response ? 'ga4_invalid_response' : 'ga4_unavailable' }, 502);
    }
  };
}
