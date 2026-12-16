import {
  randomBytes,
  createHmac,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
  createHash,
} from 'node:crypto';
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT, type JWTVerifyGetKey } from 'jose';

const issuer = 'https://appleid.apple.com';
const keys = createRemoteJWKSet(new URL(issuer + '/auth/keys'), { timeoutDuration: 3000 });
export const seconds = () => Math.floor(Date.now() / 1000);
export function config() {
  const get = (key: string) => (process.env['HU_APPLE_' + key] || '').trim();
  const team = get('TEAM_ID'),
    client = get('CLIENT_ID'),
    kid = get('KEY_ID'),
    pem = get('PRIVATE_KEY').replace(/\\n/g, '\n');
  const bridge = get('BRIDGE_SECRET'),
    seal = get('TOKEN_KEY');
  if (
    !/^[A-Z0-9]{10}$/.test(team) ||
    !/^[A-Z0-9]{10}$/.test(kid) ||
    client !== 'com.hizliulasim.app' ||
    !pem.startsWith('-----BEGIN PRIVATE KEY-----') ||
    !/^[a-f0-9]{64}$/.test(bridge) ||
    !/^[a-f0-9]{64}$/.test(seal) ||
    seal === bridge
  )
    throw Error('unconfigured');
  return { team, client, kid, pem, bridge, seal };
}
export type Config = ReturnType<typeof config>;
export function sign(purpose: string, secret: string, body: string) {
  return createHmac('sha256', secret)
    .update('hu-apple-v1\n' + purpose + '\n' + body)
    .digest('hex');
}
export function equal(a: string, b: string) {
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export const cookieName = '__Host-hu_apple';
export function challenge(secret: string, at = seconds()) {
  const cookie = randomBytes(32).toString('base64url'),
    nonce = randomBytes(32).toString('base64url');
  const prefix = at + '.' + nonce;
  return { cookie, nonce, challenge: prefix + '.' + sign('challenge', secret, prefix + '.' + cookie) };
}
export function nonceOf(token: string, cookie: string, secret: string, now = seconds()) {
  const [timestamp, nonce, mac] = token.split('.');
  if (
    !/^\d{10}\.[A-Za-z0-9_-]{43}\.[a-f0-9]{64}$/.test(token) ||
    !/^[A-Za-z0-9_-]{43}$/.test(cookie) ||
    Number(timestamp) > now + 5 ||
    Number(timestamp) < now - 300 ||
    !equal(mac, sign('challenge', secret, timestamp + '.' + nonce + '.' + cookie))
  )
    throw Error('challenge');
  return nonce;
}
export async function identity(
  token: string,
  nonce: string,
  client: string,
  resolve: JWTVerifyGetKey = keys,
) {
  const { payload } = await jwtVerify(token, resolve, {
    algorithms: ['RS256'],
    issuer,
    audience: client,
    requiredClaims: ['sub', 'nonce', 'exp', 'iat'],
    maxTokenAge: '5m',
    clockTolerance: 5,
  });
  if (
    payload.aud !== client ||
    typeof payload.sub !== 'string' ||
    !/^[a-zA-Z0-9_.-]{1,255}$/.test(payload.sub) ||
    typeof payload.nonce !== 'string' ||
    !equal(payload.nonce, nonce)
  )
    throw Error('identity');
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (
    email &&
    (email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      ![true, 'true'].includes(payload.email_verified as boolean | string))
  )
    throw Error('email');
  return { sub: payload.sub, email, hash: payload.c_hash, authorizedAt: payload.iat };
}
export async function notification(token: string, client: string, resolve: JWTVerifyGetKey = keys) {
  const { payload } = await jwtVerify(token, resolve, {
    algorithms: ['RS256'],
    issuer,
    audience: client,
    requiredClaims: ['iat', 'jti', 'events'],
    maxTokenAge: '7d',
    clockTolerance: 60,
  });
  if (
    payload.aud !== client ||
    typeof payload.jti !== 'string' ||
    !payload.jti ||
    payload.jti.length > 255 ||
    !Number.isSafeInteger(payload.iat)
  )
    throw Error('claims');
  const raw: unknown = typeof payload.events === 'string' ? JSON.parse(payload.events) : payload.events;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('events');
  const { type, sub, event_time } = raw as Record<string, unknown>;
  if (
    typeof sub !== 'string' ||
    !/^[a-zA-Z0-9_.-]{1,255}$/.test(sub) ||
    typeof type !== 'string' ||
    !['consent-revoked', 'account-deleted', 'email-enabled', 'email-disabled'].includes(type) ||
    typeof event_time !== 'number' ||
    !Number.isSafeInteger(event_time)
  )
    throw Error('event');
  const eventTime = event_time > 1e12 ? Math.floor(event_time / 1000) : event_time;
  if (eventTime <= 0 || eventTime > payload.iat! + 60) throw Error('time');
  return {
    eventTime,
    type,
    subject: createHash('sha256')
      .update(client + '\n' + sub)
      .digest('hex'),
    eventId: createHash('sha256').update(payload.jti).digest('hex'),
  };
}
export function assertCode(hash: unknown, code: string) {
  if (hash === undefined) return;
  const expected = createHash('sha256').update(code).digest().subarray(0, 16).toString('base64url');
  if (typeof hash !== 'string' || !equal(hash, expected)) throw Error('c_hash');
}
export async function postApple(
  cfg: Config,
  action: 'token' | 'revoke',
  params: Record<string, string>,
) {
  const key = await importPKCS8(cfg.pem, 'ES256');
  const secret = await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: cfg.kid })
    .setIssuedAt()
    .setIssuer(cfg.team)
    .setAudience(issuer)
    .setSubject(cfg.client)
    .setExpirationTime('5m')
    .sign(key);
  return fetch(issuer + '/auth/' + action, {
    method: 'POST',
    body: new URLSearchParams({ ...params, client_id: cfg.client, client_secret: secret }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
}
export function sealToken(refresh: string, subject: string, key: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  cipher.setAAD(Buffer.from('hu-apple:' + subject));
  const ciphertext = Buffer.concat([cipher.update(refresh, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}
export function unsealToken(payload: string, subject: string, key: string) {
  const bytes = Buffer.from(payload, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from('hu-apple:' + subject));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}
export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
export async function readInput(request: Request) {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
    !request.body ||
    Number(request.headers.get('content-length') || 0) > 16384
  )
    throw Error('input');
  const reader = request.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 16384) {
      void reader.cancel();
      throw Error('size');
    }
    chunks.push(value);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  const fields: unknown = JSON.parse(raw);
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw Error('input');
  return { raw, fields: fields as Record<string, unknown> };
}
