import { challenge, config, cookieName, json, readInput } from '../protocol.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  try {
    await readInput(req);
  } catch {
    return json({ message: 'İstek geçersiz.' }, 400);
  }
  try {
    const init = challenge(config().bridge);
    const response = json({ challenge: init.challenge, nonce: init.nonce });
    response.headers.append(
      'Set-Cookie',
      cookieName + '=' + init.cookie + '; Max-Age=300; Path=/; HttpOnly; Secure; SameSite=Strict',
    );
    return response;
  } catch {
    return json({ message: 'Apple ile giriş henüz etkin değil.' }, 503);
  }
}
