import { createHash } from 'node:crypto';
import {
  config,
  cookieName,
  identity,
  assertCode,
  nonceOf,
  postApple,
  sealToken,
  json,
  readInput,
  sign,
  seconds,
} from './protocol.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let cfg;
  const unavailable = () => json({ message: 'Apple ile giriş şu anda tamamlanamıyor.' }, 503);
  const invalid = () =>
    json({ message: 'Apple hesabı doğrulanamadı. Giriş işlemini yeniden başlatın.' }, 401);
  try {
    cfg = config();
  } catch {
    return unavailable();
  }
  let input;
  try {
    input = (await readInput(req)).fields;
  } catch {
    return json({ message: 'İstek geçersiz.' }, 400);
  }
  const { identityToken, authorizationCode, challenge, name } = input;
  if (
    typeof identityToken !== 'string' ||
    identityToken.length > 8192 ||
    typeof authorizationCode !== 'string' ||
    !/^[^\s]{1,2048}$/.test(authorizationCode) ||
    typeof challenge !== 'string'
  )
    return invalid();
  const cookie =
    (req.headers.get('cookie') || '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1) || '';
  let nonce, first;
  try {
    nonce = nonceOf(challenge, cookie, cfg.bridge);
    first = await identity(identityToken, nonce, cfg.client);
    assertCode(first.hash, authorizationCode);
  } catch {
    return invalid();
  }
  let exchange;
  try {
    const token = await postApple(cfg, 'token', {
      grant_type: 'authorization_code',
      code: authorizationCode,
    });
    if (!token.ok) return token.status === 400 ? invalid() : unavailable();
    exchange = await token.json();
  } catch {
    return unavailable();
  }
  if (
    typeof exchange?.id_token !== 'string' ||
    typeof exchange.refresh_token !== 'string' ||
    !exchange.refresh_token ||
    exchange.refresh_token.length > 4096
  )
    return invalid();
  let verified;
  try {
    verified = await identity(exchange.id_token, nonce, cfg.client);
    if (
      verified.sub !== first.sub ||
      (first.email && verified.email && verified.email !== first.email)
    )
      return invalid();
  } catch {
    return invalid();
  }
  const subject = createHash('sha256')
    .update(cfg.client + '\n' + verified.sub)
    .digest('hex');
  // Both identities require email_verified for a nonempty address. A linked subject can lack an email.
  const email = first.email || verified.email;
  const body = JSON.stringify({
    issued: seconds(),
    authorizedAt: first.authorizedAt,
    nonce,
    subject,
    email,
    emailVerified: Boolean(email),
    name: typeof name === 'string' ? name.trim().slice(0, 100) : '',
    sealed: sealToken(exchange.refresh_token, subject, cfg.seal),
  });
  try {
    const res = await fetch('https://cms.hizliulasim.com/wp-json/hizliulasim/v1/auth/apple', {
      method: 'POST',
      body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json', 'X-HU-Apple': sign('login', cfg.bridge, body) },
    });
    const reply = await res.json();
    if (res.status === 422 && reply?.code === 'apple_email_required')
      return json(
        {
          code: reply.code,
          message:
            'Yeni üyelik için Apple hesabınızdan doğrulanmış bir e-posta adresi gerekiyor. E-postamı Gizle seçeneğini de kullanabilirsiniz.',
        },
        422,
      );
    if (res.status === 409 && reply?.code === 'account_link_required')
      return json(
        {
          code: reply.code,
          message: 'Bu adresle kayıtlı bir hesap var. Lütfen mevcut giriş yönteminizi kullanın.',
        },
        409,
      );
    if (!res.ok) return unavailable();
    const user = reply?.user,
      tokens = reply?.tokens;
    if (
      !Number.isSafeInteger(user?.id) ||
      user.id <= 0 ||
      typeof user.email !== 'string' ||
      typeof user.username !== 'string' ||
      typeof user.name !== 'string' ||
      !Number.isSafeInteger(tokens?.expires_in) ||
      tokens.expires_in < 1 ||
      ![tokens.access_token, tokens.refresh_token].every(
        (v) => typeof v === 'string' && v.length > 0 && v.length <= 3800,
      )
    )
      return unavailable();
    const response = json({ user: { ...user, apple_linked: true } });
    const put = (key: string, value: string, age: number) =>
      response.headers.append(
        'Set-Cookie',
        key +
          '=' +
          encodeURIComponent(value) +
          '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' +
          age,
      );
    put('auth_token', tokens.access_token, tokens.expires_in);
    put('refresh_token', tokens.refresh_token, 2592000);
    put(cookieName, '', 0);
    return response;
  } catch {
    return unavailable();
  }
}
