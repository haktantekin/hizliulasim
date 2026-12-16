import { config, postApple, unsealToken, equal, readInput, sign, seconds, json } from '../protocol.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// WordPress server-to-server only, idempotent during a brief retry window.
export async function POST(req: Request) {
  let cfg;
  try {
    cfg = config();
  } catch {
    return json({ ok: false }, 503);
  }
  let refresh;
  try {
    const { raw, fields } = await readInput(req);
    const { sealed, subject, issued } = fields;
    if (
      !equal(req.headers.get('X-HU-Apple') || '', sign('revoke', cfg.bridge, raw)) ||
      typeof issued !== 'number' ||
      Math.abs(seconds() - issued) > 60 ||
      typeof subject !== 'string' ||
      !/^[0-9a-f]{64}$/.test(subject) ||
      typeof sealed !== 'string' ||
      sealed.length > 6200
    )
      throw Error();
    refresh = unsealToken(sealed, subject, cfg.seal);
  } catch {
    return json({ ok: false }, 401);
  }
  try {
    const res = await postApple(cfg, 'revoke', { token: refresh, token_type_hint: 'refresh_token' });
    if (res.status === 200) return json({ ok: true });
  } catch {}
  return json({ ok: false }, 502);
}
