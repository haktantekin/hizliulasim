import { randomBytes } from 'node:crypto';
import { importPKCS8 } from 'jose';
import { config, equal, json, seconds, sign } from '../protocol.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Verify a fresh response from the configured WordPress bridge without starting an Apple session.
async function probe(): Promise<boolean> {
  try {
    const cfg = config();
    await importPKCS8(cfg.pem, 'ES256');
    const nonce = randomBytes(32).toString('base64url');
    const body = JSON.stringify({ issued: seconds(), nonce });
    const response = await fetch('https://cms.hizliulasim.com/wp-json/hizliulasim/v1/auth/apple/ready', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/json', 'X-HU-Apple': sign('ready', cfg.bridge, body) },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return false;
    const reply = await response.json();
    return (
      reply?.ready === true &&
      reply.nonce === nonce &&
      typeof reply.signature === 'string' &&
      reply.signature.length === 64 &&
      equal(reply.signature, sign('ready-response', cfg.bridge, nonce))
    );
  } catch {
    return false;
  }
}

// Share simultaneous probes within one process, but never cache the result.
let pending: Promise<boolean> | undefined;
export async function GET() {
  pending ??= probe().finally(() => { pending = undefined; });
  return json({ ready: await pending });
}
