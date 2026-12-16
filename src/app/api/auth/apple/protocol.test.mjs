import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { generateKeyPair, exportJWK, exportPKCS8, SignJWT, createLocalJWKSet } from 'jose';
import {
  identity,
  sealToken,
  unsealToken,
  challenge,
  nonceOf,
  sign,
  assertCode,
} from './protocol.ts';
import { POST as begin } from './challenge/route.ts';
import { POST as finish } from './route.ts';
import { POST as revoke } from './revoke/route.ts';
import { POST as events } from './notifications/route.ts';
import { GET as status } from './status/route.ts';
import { notification } from './protocol.ts';

const random = () => randomBytes(32).toString('hex');
const client = 'com.hizliulasim.app';
const apple = await generateKeyPair('RS256');
const jwks = { keys: [{ ...(await exportJWK(apple.publicKey)), kid: 'apple-test', alg: 'RS256' }] };
async function token(nonce, sub = 'apple.test', aud = client, verified = true, email = 'test@example.org') {
  const claims = email == null ? { nonce } : { nonce, email, email_verified: verified };
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'apple-test' })
    .setIssuedAt()
    .setExpirationTime('2m')
    .setIssuer('https://appleid.apple.com')
    .setSubject(sub)
    .setAudience(aud)
    .sign(apple.privateKey);
}
test('Challenge doğru çereze bağlanır ve süresi dolunca reddedilir', () => {
  const secret = random(),
    begin = challenge(secret, 1000000000);
  assert.equal(nonceOf(begin.challenge, begin.cookie, secret, 1000000300), begin.nonce);
  assert.throws(() => nonceOf(begin.challenge, begin.cookie, secret, 1000000301));
  assert.throws(() => nonceOf(begin.challenge, challenge(secret).cookie, secret, 1000000001));
});
test('Apple imzası, kullanıcı, istemci, nonce ve e-posta kontrolü', async () => {
  const key = createLocalJWKSet(jwks);
  const jwt = await token('a');
  assert.equal((await identity(jwt, 'a', client, key)).sub, 'apple.test');
  await assert.rejects(identity(jwt, 'b', client, key));
  await assert.rejects(identity(jwt, 'a', 'other.client', key));
  await assert.rejects(identity(await token('a', 'apple.test', client, 'false'), 'a', client, key));
  await assert.rejects(identity(jwt.slice(0, -9) + 'abcdefghi', 'a', client, key));
  const codeHash = createHash('sha256').update('code').digest().subarray(0, 16).toString('base64url');
  assertCode(codeHash, 'code');
  assert.throws(() => assertCode(codeHash, 'different'));
});
test('Yenileme belirtecinin zarfı başka hesaba taşınamaz', () => {
  const key = random(),
    encrypted = sealToken('opaque-data', 'one', key);
  assert.equal(unsealToken(encrypted, 'one', key), 'opaque-data');
  assert.throws(() => unsealToken(encrypted, 'two', key));
  assert.throws(() => unsealToken(encrypted, 'one', random()));
});
async function eventJwt(type = 'consent-revoked', when = Date.now(), aud = client, asString = false) {
  const details = { type, sub: 'apple.test', event_time: when };
  return new SignJWT({ events: asString ? JSON.stringify(details) : details })
    .setProtectedHeader({ alg: 'RS256', kid: 'apple-test' })
    .setIssuer('https://appleid.apple.com')
    .setAudience(aud)
    .setJti('unique-id')
    .setIssuedAt()
    .sign(apple.privateKey);
}
test('Apple olaylarında imza, istemci, tip ve olay zamanı denetlenir', async () => {
  const local = createLocalJWKSet(jwks),
    now = Math.floor(Date.now() / 1000);
  const valid = await eventJwt('account-deleted', now, client, true);
  const parsed = await notification(valid, client, local);
  assert.equal(parsed.type, 'account-deleted');
  assert.equal(parsed.eventTime, now);
  assert.equal(
    (await notification(await eventJwt('consent-revoked', now * 1000), client, local)).eventTime,
    now,
  );
  await assert.rejects(notification(valid, 'foreign.app', local));
  await assert.rejects(notification(valid.slice(0, -10) + 'abcdefghij', client, local));
  await assert.rejects(notification(await eventJwt('other'), client, local));
  await assert.rejects(notification(await eventJwt('consent-revoked', now + 600), client, local));
  await assert.rejects(notification(await token('noevent'), client, local));
});
async function installTestConfig(t) {
  const clientKey = await generateKeyPair('ES256', { extractable: true });
  const config = {
    TEAM_ID: '0123456789',
    KEY_ID: '1234567890',
    CLIENT_ID: client,
    PRIVATE_KEY: await exportPKCS8(clientKey.privateKey),
    BRIDGE_SECRET: random(),
    TOKEN_KEY: random(),
  };
  for (const [k, v] of Object.entries(config)) process.env['HU_APPLE_' + k] = v;
  t.after(() => {
    for (const k of Object.keys(config)) delete process.env['HU_APPLE_' + k];
  });
  return config;
}
const request = (body, headers = {}) =>
  new Request('https://test.invalid', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

test('Durum sorgusu anahtar ve imzalı WordPress yanıtını denetler, çerez ve özel bilgi döndürmez', async (t) => {
  const cfg = await installTestConfig(t);
  let calls = 0;
  let mode = 'ok';
  const nonces = new Set();
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls++;
    assert.equal(String(url), 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/auth/apple/ready');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.redirect, 'error');
    assert.ok(opts.signal instanceof AbortSignal);
    assert.equal(opts.headers['X-HU-Apple'], sign('ready', cfg.BRIDGE_SECRET, opts.body));
    const data = JSON.parse(opts.body);
    assert.deepEqual(Object.keys(data).sort(), ['issued', 'nonce']);
    assert.ok(Math.abs(data.issued - Math.floor(Date.now() / 1000)) < 5);
    assert.match(data.nonce, /^[a-zA-Z0-9_-]{43}$/);
    assert.equal(nonces.has(data.nonce), false);
    nonces.add(data.nonce);
    if (mode === 'timeout') throw new Error('timeout');
    if (mode === 'invalid-json') return new Response('not-json');
    const nonce = mode === 'different-nonce' ? 'other' : data.nonce;
    const signature = sign('ready-response', mode === 'wrong-secret' ? random() : cfg.BRIDGE_SECRET, nonce);
    return Response.json({ ready: mode !== 'not-ready', nonce, signature }, { status: mode === 'bad-status' ? 503 : 200 });
  });
  async function verify(ready) {
    const response = await status();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await response.json(), { ready });
  }
  delete process.env.HU_APPLE_TEAM_ID;
  await verify(false);
  process.env.HU_APPLE_TEAM_ID = cfg.TEAM_ID;
  process.env.HU_APPLE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\ninvalid\n-----END PRIVATE KEY-----';
  await verify(false);
  assert.equal(calls, 0);
  process.env.HU_APPLE_PRIVATE_KEY = cfg.PRIVATE_KEY;
  await Promise.all([verify(true), verify(true)]);
  assert.equal(calls, 1);
  for (mode of ['wrong-secret', 'different-nonce', 'not-ready', 'bad-status', 'invalid-json', 'timeout']) {
    await verify(false);
  }
  mode = 'ok';
  await verify(true);
  assert.equal(calls, 8);
});

test('Çevrimdışı uçtan uca imzalı akış, oturum çerezleri ve iptal', async (t) => {
  const config = await installTestConfig(t);
  const start = await begin(request({}));
  const { nonce, challenge } = await start.json();
  const cookie = start.headers.get('set-cookie').split(';')[0];
  const id = await token(nonce),
    login = { identityToken: id, authorizationCode: 'single-use', challenge, name: 'Test' };
  let saved,
    used = false,
    revoked = false;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (String(url) === 'https://appleid.apple.com/auth/keys') return Response.json(jwks);
    if (String(url) === 'https://appleid.apple.com/auth/token') {
      if (used) return Response.json({}, { status: 400 });
      used = true;
      return Response.json({ id_token: id, refresh_token: 'apple-refresh' });
    }
    if (String(url) === 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/auth/apple') {
      assert.equal(sign('login', config.BRIDGE_SECRET, opts.body), opts.headers['X-HU-Apple']);
      assert.ok(!opts.body.includes('apple-refresh'));
      saved = JSON.parse(opts.body);
      assert.equal(saved.emailVerified, true);
      return Response.json({
        user: { id: 1, username: 'test', name: 'Test', email: saved.email },
        tokens: { access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 86400 },
      });
    }
    if (String(url) === 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/auth/apple/notifications') {
      assert.equal(sign('notification', config.BRIDGE_SECRET, opts.body), opts.headers['X-HU-Apple']);
      const event = JSON.parse(opts.body);
      assert.equal(event.subject, saved.subject);
      assert.equal(event.type, 'consent-revoked');
      assert.equal(event.email, undefined);
      return Response.json({ ok: true });
    }
    if (String(url) === 'https://appleid.apple.com/auth/revoke') {
      assert.equal(opts.body.get('token'), 'apple-refresh');
      revoked = true;
      return new Response('');
    }
    throw Error('Unrecognized endpoint');
  });
  assert.equal((await finish(request(login))).status, 401);
  const result = await finish(request(login, { cookie }));
  assert.equal(result.status, 200);
  const member = await result.json();
  assert.deepEqual(Object.keys(member), ['user']);
  assert.equal(member.user.apple_linked, true);
  assert.equal((await events(request({ payload: id }))).status, 401);
  assert.equal((await events(request({ payload: await eventJwt() }))).status, 200);
  assert.match(result.headers.get('set-cookie'), /auth_token=test-access/);
  assert.match(result.headers.get('set-cookie'), /refresh_token=test-refresh/);
  assert.equal((await finish(request(login, { cookie }))).status, 401);
  const body = { issued: Math.floor(Date.now() / 1000), subject: saved.subject, sealed: saved.sealed };
  assert.equal((await revoke(request(body))).status, 401);
  assert.equal(
    (
      await revoke(
        request(body, { 'X-HU-Apple': sign('revoke', config.BRIDGE_SECRET, JSON.stringify(body)) }),
      )
    ).status,
    200,
  );
  assert.equal(revoked, true);
});

test('Dönen Apple hesabı e-postasız açılır, farklı hesap ve çelişkili adresler reddedilir', async (t) => {
  const cfg = await installTestConfig(t);
  let exchangeId, received, newUser;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (String(url) === 'https://appleid.apple.com/auth/keys') return Response.json(jwks);
    if (String(url) === 'https://appleid.apple.com/auth/token') {
      return Response.json({ id_token: exchangeId, refresh_token: 'apple-refresh' });
    }
    if (String(url) === 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/auth/apple') {
      assert.equal(sign('login', cfg.BRIDGE_SECRET, opts.body), opts.headers['X-HU-Apple']);
      received = JSON.parse(opts.body);
      if (newUser && !received.email)
        return Response.json({ code: 'apple_email_required', message: 'internal' }, { status: 422 });
      return Response.json({
        user: { id: 1, username: 'test', name: 'Test', email: received.email || 'stored@example.org' },
        tokens: { access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 86400 },
      });
    }
    throw Error('Unrecognized endpoint');
  });
  async function attempt(first, second, options = {}) {
    received = undefined;
    newUser = !!options.newUser;
    const start = await begin(request({}));
    const { nonce, challenge } = await start.json();
    const cookie = start.headers.get('set-cookie').split(';')[0];
    const identityToken = await token(nonce, 'apple.test', client, true, first);
    exchangeId = await token(nonce, options.sub, client, options.verified, second);
    return finish(request({ identityToken, authorizationCode: random(), challenge }, { cookie }));
  }
  const email = 'hidden@privaterelay.appleid.com';
  for (const [first, second] of [[email, null], [null, email], [email, email]]) {
    const response = await attempt(first, second);
    assert.equal(response.status, 200);
    assert.equal(received.email, email);
    assert.equal(received.emailVerified, true);
  }
  const repeat = await attempt(null, null);
  assert.equal(repeat.status, 200);
  assert.equal(received.email, '');
  assert.equal(received.emailVerified, false);
  assert.equal((await repeat.json()).user.email, 'stored@example.org');
  const signup = await attempt(null, null, {newUser: true});
  assert.equal(signup.status, 422);
  assert.equal(signup.headers.get('set-cookie'), null);
  const error = await signup.json();
  assert.equal(error.code, 'apple_email_required');
  assert.doesNotMatch(error.message, /internal/);
  for (const resp of [
    () => attempt(email, 'other@example.org'),
    () => attempt(email, email, { sub: 'other.apple.account' }),
    () => attempt(null, email, { verified: false }),
  ]) {
    const response = await resp();
    assert.equal(response.status, 401);
    assert.equal(received, undefined);
  }
});

test('Tek satırlı PEM anahtarının okunması, iOS çerez ayarları ve tek kullanımlık istek', async (t) => {
  const cfg = await installTestConfig(t);
  process.env.HU_APPLE_PRIVATE_KEY = cfg.PRIVATE_KEY.replace(/\n/g, '\\n');
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(String(url), 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/auth/apple/ready');
    const { nonce } = JSON.parse(opts.body);
    return Response.json({ ready: true, nonce, signature: sign('ready-response', cfg.BRIDGE_SECRET, nonce) });
  });
  assert.deepEqual(await (await status()).json(), { ready: true });
  const init = await begin(request({}));
  assert.equal(init.status, 200);
  assert.match(init.headers.get('cache-control'), /private, no-store/);
  const { challenge: state, nonce } = await init.json();
  const [cookie, ...flags] = init.headers.get('set-cookie').split('; ');
  assert.match(cookie, /^__Host-hu_apple=[a-zA-Z0-9_-]{43}$/);
  assert.deepEqual(flags.sort(), ['HttpOnly', 'Max-Age=300', 'Path=/', 'SameSite=Strict', 'Secure']);
  assert.equal(nonceOf(state, cookie.split('=')[1], cfg.BRIDGE_SECRET), nonce);
  const next = await begin(request({}));
  assert.notEqual((await next.json()).nonce, nonce);
  assert.notEqual(next.headers.get('set-cookie'), init.headers.get('set-cookie'));
});
