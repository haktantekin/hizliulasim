import { request } from 'node:https';
import { Readable } from 'node:stream';

// The default fetch connect timeout exceeds the entire analytics deadline.
// Wait for a verified TLS socket before writing any header or POST body.
// Only a failed handshake is eligible for a transport retry.
export function sendCmsRequest(url: URL, init: RequestInit): Promise<Response> {
  if (url.protocol !== 'https:') return fetch(url, init); // Local stop-alert fixture.
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string') headers.set('content-length', String(Buffer.byteLength(init.body)));
  headers.set('accept', 'application/json');
  return new Promise((resolve, reject) => {
    let submitted = false;
    const req = request(url, {
      method: 'POST', headers: Object.fromEntries(headers), signal: init.signal ?? undefined,
    }, response => {
      const status = response.statusCode ?? 502;
      const headers = new Headers();
      for (const key of ['content-type', 'server', 'x-robots-tag', 'x-wp-total',
        'x-litespeed-cache-control', 'retry-after', 'x-hizliulasim-analytics-events']) {
        const value = response.headers[key];
        if (typeof value === 'string') headers.set(key, value);
      }
      const noContent = status === 204 || status === 205 || status >= 300;
      if (noContent) response.resume();
      resolve(new Response(noContent ? null : Readable.toWeb(response) as ReadableStream, { status, headers }));
    });
    const timer = setTimeout(() => req.destroy(new Error('CMS connection deadline')), 1800);
    req.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (!submitted && !init.signal?.aborted && (error.message === 'CMS connection deadline'
        || ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EAI_AGAIN'].includes(error.code ?? ''))) {
        reject(new Error('CMS connection not established', { cause: { code: 'CMS_BEFORE_WRITE' } }));
      } else {
        reject(error);
      }
    });
    req.once('socket', socket => {
      const submit = () => {
        clearTimeout(timer);
        if (req.destroyed || init.signal?.aborted) return;
        submitted = true;
        req.end(init.body ?? undefined);
      };
      if (req.reusedSocket || !socket.connecting) submit();
      else socket.once('secureConnect', submit);
    });
  });
}
