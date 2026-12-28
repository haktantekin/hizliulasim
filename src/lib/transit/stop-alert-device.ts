import { validStopRule, type ArrivalTrack, type StopRule } from './stop-alerts.ts';

export type LocalAlert = {
  rule: StopRule; name: string; tracks: ArrivalTrack[]; expires: number;
};
const localKey = (uid: number) => 'hu-stop-alerts:' + uid;
export const alertChange = 'hu-stop-alert-change';
export const alertWorker = '/yol-tarifi-offline-worker.js';

export function loadLocal(uid: number): LocalAlert[] {
  try {
    const rows = JSON.parse(localStorage.getItem(localKey(uid)) || '[]');
    return rows.filter((row: LocalAlert) => validStopRule(row.rule) && typeof row.name === 'string'
      && Array.isArray(row.tracks) && (!row.expires || row.expires > Date.now()));
  } catch {
    return [];
  }
}

export function writeLocal(uid: number, rows: LocalAlert[], notify = true) {
  if (rows.length) localStorage.setItem(localKey(uid), JSON.stringify(rows));
  else localStorage.removeItem(localKey(uid));
  if (notify) window.dispatchEvent(new Event(alertChange));
}

export function canPush() {
  return window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function currentPush() {
  if (!canPush()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  if (!registration?.active?.scriptURL.endsWith(alertWorker)) return null;
  return registration.pushManager.getSubscription();
}

export async function disconnectPush(uid?: number) {
  const sub = await currentPush().catch(() => null);
  if (!sub) return;
  if (uid) {
    await fetch('/api/auth/stop-alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ action: 'disconnect', userId: uid, endpoint: sub.endpoint }),
      signal: AbortSignal.timeout(2500),
    }).catch(() => undefined);
  }
  await sub.unsubscribe().catch(() => undefined);
}

// Called only from the user's save action. Opening the dialog must never
// disconnect notifications, including on a device with an old VAPID key.
export async function subscribeForAlerts(manager: PushManager, key: string) {
  if (!/^[A-Za-z0-9_-]{87}=?$/.test(key)) throw new Error('Bildirim anahtarı geçersiz.');
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4)),
    ch => ch.charCodeAt(0));
  const existing = await manager.getSubscription();
  const previousKey = existing?.options?.applicationServerKey;
  if (existing && previousKey) {
    const old = new Uint8Array(previousKey);
    if (old.length === bytes.length && old.every((value, i) => bytes[i] === value)) return existing;
    // Do not drop an existing subscription if the replacement key was
    // truncated or misconfigured. Use the browser's P-256 validation.
    await crypto.subtle.importKey('raw', bytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!await existing.unsubscribe()) throw new Error('Bildirim kaydı yenilenemedi. Tekrar dene.');
  }
  return manager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
}

export async function enablePush(key: string) {
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') throw new Error('Bildirim izni verilmedi. Tarayıcı ayarlarından izin verebilir veya yalnızca açık ekranda uyarı alabilirsin.');
  await navigator.serviceWorker.register(alertWorker, { scope: '/' });
  const worker = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('Bildirim servisi başlatılamadı.')), 12000)),
  ]);
  if (!worker.active?.scriptURL.endsWith(alertWorker)) throw new Error('Bildirim servisi başlatılamadı.');
  return subscribeForAlerts(worker.pushManager, key);
}

export async function requestAlerts<T>(userId: number, stopCode: string, data: object): Promise<T> {
  const response = await fetch('/api/auth/stop-alerts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
    body: JSON.stringify({ userId, stopCode, ...data }), signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401) throw new Error('Oturumun sona erdi. Tekrar giriş yap.');
  if (response.status === 409) throw new Error('Önce bu durağı hesabındaki favorilere ekle.');
  if (response.status === 429) throw new Error('En fazla 30 bildirim kurabilirsin.');
  if (!response.ok) throw new Error('Bildirim bilgileri alınamadı. Lütfen tekrar dene.');
  return response.json();
}
