import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseWalkReport } from '../../../../lib/transit/walk-report.ts';
import { previewScope } from '../../../../lib/transit/walk-storage.ts';

const maxBytes = 4096;
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

function result(status: number) {
  return Response.json({ saved: status === 201 || status === 200 }, {
    status, headers: { 'Cache-Control': 'private, no-store' },
  });
}

// Per-process backstop. The proxy replaces X-Real-IP. Never write IPs to disk.
export function createReportHandler(directory: string, live = false) {
  const submitted = new Map<string, number>();
  let minute = 0, total = 0;
  return async (request: Request) => {
    const url = new URL(request.url);
    // Next dev can normalize the URL to localhost even on a 127.0.0.1 tab.
    const host = request.headers.get('host') ?? url.host;
    const origin = request.headers.get('origin');
    const allowed = live ? origin === 'https://hizliulasim.com' && host === 'hizliulasim.com'
      : loopback.has(url.hostname) && origin === url.protocol + '//' + host &&
        URL.canParse(origin) && loopback.has(new URL(origin).hostname) && new URL(origin).port === url.port;
    if (!allowed || (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin'))
      return result(403);
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' ||
        request.headers.has('content-encoding')) return result(415);
    if (Number(request.headers.get('content-length')) > maxBytes) return result(413);
    if (!request.body) return result(400);

    const reader = request.body.getReader();
    let report, scope;
    try {
      scope = previewScope(request);
      const chunks: Uint8Array[] = [];
      let length = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > maxBytes) {
          await reader.cancel().catch(() => {});
          return result(413);
        }
        chunks.push(value);
      }
      report = parseWalkReport(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    } catch {
      return result(400);
    } finally {
      reader.releaseLock();
    }
    if (!report) return result(400);

    if (live) {
      const now = Math.floor(Date.now() / 60000);
      if (minute !== now) {
        minute = now;
        submitted.clear();
        total = 0;
      }
      const ip = request.headers.get('x-real-ip') ?? 'unknown';
      const count = submitted.get(ip) ?? 0;
      if (count >= 8 || total >= 120) return result(429);
      submitted.set(ip, count + 1);
      total++;
    }
    const file = join(directory, report.id + '.json');
    try {
      if (!live) await mkdir(directory, { recursive: true, mode: 0o700 });
      const entry = { status: 'pending', receivedAt: new Date().toISOString(), report, scope };
      await writeFile(file, JSON.stringify(entry) + '\n', { flag: 'wx', mode: live ? 0o640 : 0o600 });
      return result(201);
    } catch (error) {
      // An interrupted response may be retried. Never replace a previous report.
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        try {
          const previous = JSON.parse(await readFile(file, 'utf8'));
          return result(previous.scope === scope && JSON.stringify(previous.report) === JSON.stringify(report) ? 200 : 409);
        } catch {
          return result(503);
        }
      }
      return result(503);
    }
  };
}
