import { sendCmsRequest } from './cms-connection.ts';
import { cmsPost } from './cms-post.ts';
import { createHash, createHmac } from 'node:crypto';
import type { PushSubscription } from 'web-push';

export function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !URL.canParse(endpoint)) return false;
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
    url.href !== endpoint || url.pathname.length < 2) return false;
  // Never forward a browser-supplied request to arbitrary hosts or services.
  if (url.hostname === 'fcm.googleapis.com') return /^\/(?:wp|fcm\/send)\/[\w:-]+$/u.test(url.pathname);
  return url.hostname === 'web.push.apple.com' || url.hostname === 'updates.push.services.mozilla.com'
    || /^[a-z0-9.-]+\.notify\.windows\.com$/u.test(url.hostname);
}

export function validPush(data: unknown): data is PushSubscription {
  const sub = data as PushSubscription | null;
  if (!validEndpoint(sub?.endpoint) || !sub?.keys) return false;
  const { auth, p256dh } = sub.keys;
  return typeof auth === 'string' && /^[\w-]{22}$/u.test(auth) &&
    typeof p256dh === 'string' && /^[\w-]{87}$/u.test(p256dh) && Buffer.from(p256dh, 'base64url')[0] === 4;
}

export function deviceId(endpoint: string) {
  return createHash('sha256').update(endpoint).digest('hex');
}

// Use an isolated key for stop alerts, as in the live journey service. The
// shared deployment key and the derived secret never travel in an HTTP header.
function serviceSecret() {
  const dedicated = process.env.HU_STOP_ALERT_SECRET?.trim();
  if (dedicated) return dedicated.length >= 32 ? dedicated : null;
  const key = process.env.REVALIDATION_SECRET?.trim();
  return key ? createHmac('sha256', key).update('hizliulasim/transit/stop-alerts/v1').digest('hex') : null;
}

export function pushSettings() {
  const publicKey = process.env.STOP_ALERT_VAPID_PUBLIC_KEY;
  const privateKey = process.env.STOP_ALERT_VAPID_PRIVATE_KEY;
  return publicKey && privateKey && serviceSecret() && process.env.CRON_SECRET
    ? { subject: 'https://hizliulasim.com', publicKey, privateKey } : null;
}

export class AlertServiceError extends Error {
  status: number;
  constructor(status: number) {
    super('Durak bildirimi işlenemedi.');
    this.status = status;
  }
}

export async function alertStore<T>(data: object, token?: string): Promise<T> {
  const root = process.env.NEXT_PUBLIC_WP_API_URL || 'https://cms.hizliulasim.com/wp-json';
  const url = new URL(root.replace(/\/wp\/v2\/?$/u, '').replace(/\/$/u, '') + '/hizliulasim/v1/stop-alerts');
  const secret = serviceSecret();
  if (!secret || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/wp-json/hizliulasim/v1/stop-alerts') || (url.protocol !== 'https:' &&
    !(process.env.NODE_ENV !== 'production' && url.hostname === '127.0.0.1' && url.protocol === 'http:'))) {
    throw new AlertServiceError(503);
  }
  const body = JSON.stringify({ ...data, issuedAt: Date.now() });
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  const queue = 'action' in data && (data.action === 'claim' || data.action === 'finish');
  const response = await cmsPost(url, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(queue ? 10_000 : 9000),
    headers: { 'Content-Type': 'application/json', 'X-HU-Stop-Signature': signature,
      ...(token && { Authorization: 'Bearer ' + token }) },
    body,
  }, queue ? 'queue' : 'alerts', sendCmsRequest);
  if (!response.ok) throw new AlertServiceError(response.status);
  return response.json();
}
