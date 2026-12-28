import { timingSafeEqual } from 'node:crypto';
import { getAnonymousAnalyticsSecret } from '../../../../lib/anonymousAnalyticsSecret.ts';
import { cmsPost } from '../../../../services/cms-post.ts';
import { sendCmsRequest } from '../../../../services/cms-connection.ts';
import { botCmsHeaders, botProof } from '../bot-traffic.ts';
import { defaultAnalyticsApi, getAnalyticsUpstream } from '../upstream.ts';

function reply(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function createBotRelay({
  secret = getAnonymousAnalyticsSecret(), wpApi = defaultAnalyticsApi,
  send = sendCmsRequest, now = Date.now,
} = {}) {
  const endpoint = getAnalyticsUpstream(wpApi, 'bot');
  return async (request: Request) => {
    if (!secret || !endpoint) return reply(503);
    const bot = request.headers.get('x-hu-bot') ?? '';
    const path = request.headers.get('x-hu-path') ?? '';
    const time = request.headers.get('x-hu-time') ?? '';
    const proof = request.headers.get('x-hu-proof') ?? '';
    if (request.method !== 'POST' || new URL(request.url).search || !/^[a-z_]{1,40}$/.test(bot)
      || !path.startsWith('/') || path.length > 512 || /[?#]/.test(path)
      || !/^\d{13}$/.test(time) || Math.abs(now() - Number(time)) > 30000
      || !/^[a-f0-9]{64}$/.test(proof)
      || !timingSafeEqual(Buffer.from(proof), Buffer.from(botProof(secret, bot, path, time)))) return reply(403);
    try {
      const response = await cmsPost(endpoint, {
        method: 'POST', headers: botCmsHeaders(secret, bot, path), signal: AbortSignal.timeout(9500),
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      }, 'analytics', send);
      return reply(response.status === 204 ? 204 : 502);
    } catch {
      return reply(502);
    }
  };
}
