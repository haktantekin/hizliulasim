import { config, notification, readInput, seconds, json, sign } from '../protocol.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let cfg;
  try {
    cfg = config();
  } catch {
    return json({ ok: false }, 503);
  }
  let event;
  try {
    const { fields } = await readInput(req);
    if (typeof fields.payload !== 'string' || fields.payload.length > 15000)
      return json({ ok: false }, 400);
    event = await notification(fields.payload, cfg.client);
  } catch (error) {
    if (error instanceof TypeError || (error instanceof Error && error.name === 'JWKSTimeout'))
      return json({ ok: false }, 503);
    return json({ ok: false }, 401);
  }
  const body = JSON.stringify({ ...event, issued: seconds() });
  try {
    const response = await fetch(
      'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/auth/apple/notifications',
      {
        method: 'POST',
        body,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
        headers: {
          'Content-Type': 'application/json',
          'X-HU-Apple': sign('notification', cfg.bridge, body),
        },
      },
    );
    if (response.ok && (await response.json())?.ok === true) return json({ ok: true });
  } catch {}
  return json({ ok: false }, 503);
}
