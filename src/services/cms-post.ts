// Shared only by server-side WordPress calls with a replayable body.
// A response timeout or reset can happen *after* a counter was incremented.
type CmsOperation = 'analytics' | 'alerts' | 'queue';
type CmsPostInit = RequestInit & { method: 'POST'; signal: AbortSignal; body?: string };
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function beforeConnect(error: unknown) {
  const cause = (error as { cause?: { code?: string; syscall?: string } })?.cause;
  return cause?.code === 'CMS_BEFORE_WRITE' || cause?.code === 'UND_ERR_CONNECT_TIMEOUT' || cause?.code === 'EAI_AGAIN'
    || cause?.code === 'ECONNREFUSED' || (cause?.code === 'ETIMEDOUT' && cause.syscall === 'connect');
}

// The hosting gateway sometimes refuses a connection with its own 503 HTML
// page before WordPress runs. Never retry a WordPress REST write on an
// application error, generic 5xx, lost response, or an ambiguous timeout.
function gatewayBusy(response: Response) {
  return response.status === 503 && /^gws\b/i.test(response.headers.get('server') ?? '')
    && /^text\/html\b/i.test(response.headers.get('content-type') ?? '')
    && !response.headers.has('x-wp-total') && !response.headers.has('x-robots-tag')
    && !response.headers.has('x-litespeed-cache-control');
}

export function gatewayRetryMs(retry: string | null, now = Date.now()) {
  if (!retry) return 0;
  const ms = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - now;
  // The production gateway asks clients to wait six seconds. Obey it once
  // within the request deadline, with time left for a WordPress response.
  return Number.isFinite(ms) && ms <= 6500 ? Math.max(0, ms) : null;
}

function waitMs(attempt: number, response?: Response) {
  const backoff = [180, 420, 950][attempt] + Math.floor(Math.random() * 130);
  const ms = gatewayRetryMs(response?.headers.get('retry-after') ?? null);
  if (ms === null) return null;
  return ms > 1800 ? ms + Math.floor(Math.random() * 200) : Math.max(ms, backoff);
}

export async function cmsPost(
  url: URL, init: CmsPostInit, operation: CmsOperation, send: (url: URL, init: CmsPostInit) => Promise<Response> = fetch, pause = delay,
): Promise<Response> {
  // Use one deadline for all attempts. Queue claims are leased and completion
  // writes are conditional on that lease. Never replay an actual web push.
  const queue = operation === 'queue';
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    init.signal.throwIfAborted();
    let response: Response | undefined;
    try {
      response = await send(url, init);
    } catch (error) {
      if (attempt >= 2 || init.signal.aborted || !beforeConnect(error)) {
        if (process.env.VERCEL === '1') process.stderr.write(`cms-post ${operation} ${init.signal.aborted ? 'deadline' : 'transport'} ${attempt + 1}\n`);
        throw error;
      }
    }
    if (response?.ok) return response;
    const repeatable = !response || gatewayBusy(response)
      || (queue && (response.status === 502 || response.status === 503 || response.status === 504));
    const wait = repeatable && attempt < (queue ? 3 : 2) ? waitMs(attempt, response) : null;
    if (response && (wait === null || Date.now() - started + wait > 7000 || init.signal.aborted)) {
      if (process.env.VERCEL === '1' && response.status >= 500) {
        const type = response.headers.get('content-type') ?? '';
        const kind = type.includes('json') ? 'json' : type.includes('html') ? 'html' : 'other';
        process.stderr.write(`cms-post ${operation} ${response.status} ${kind} ${gatewayBusy(response) ? 'gateway' : 'upstream'} ${attempt + 1}\n`);
      }
      return response;
    }
    await response?.body?.cancel().catch(() => {});
    await pause(wait!);
  }
}
