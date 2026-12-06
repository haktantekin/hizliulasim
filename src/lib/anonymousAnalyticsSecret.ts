import { createHmac } from 'node:crypto';

export function getAnonymousAnalyticsSecret(
  dedicated = process.env.ANONYMOUS_ANALYTICS_SECRET,
  revalidation = process.env.REVALIDATION_SECRET,
): string {
  const dedicatedKey = dedicated?.trim();
  if (dedicatedKey) return dedicatedKey;

  const revalidationKey = revalidation?.trim();
  if (!revalidationKey) return '';

  return createHmac('sha256', revalidationKey).update('hizliulasim/analytics/page-view/v1').digest('hex');
}
