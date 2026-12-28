import { createHash } from 'node:crypto';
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

export function pushSettings() {
  const publicKey = process.env.STOP_ALERT_VAPID_PUBLIC_KEY;
  const privateKey = process.env.STOP_ALERT_VAPID_PRIVATE_KEY;
  return publicKey && privateKey && (process.env.HU_STOP_ALERT_SECRET?.length ?? 0) >= 32 && process.env.CRON_SECRET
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
  const secret = process.env.HU_STOP_ALERT_SECRET;
  if (!secret || secret.length < 32 || (url.protocol !== 'https:' &&
    !(process.env.NODE_ENV !== 'production' && url.hostname === '127.0.0.1' && url.protocol === 'http:'))) {
    throw new AlertServiceError(503);
  }
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(7000),
    headers: { 'Content-Type': 'application/json', 'X-HU-Stop-Secret': secret,
      ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new AlertServiceError(response.status);
  return response.json();
}
