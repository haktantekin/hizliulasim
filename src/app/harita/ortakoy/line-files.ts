import { routeFileCode } from '../../../lib/maps/iett-link.ts';

export const planUrl = (root: string, code: string) => root + '/routes/' + code + '.json';
export const roadUrl = (root: string, id: string) => root + '/roads/' + id + '.json';
export const preferredWay = (way: string) => way === 'G' ? 'D' : 'G';

// Only public, versioned files for the line being opened. Live positions
// have their own session-bound handoff in line-start.
type Job = {
  abort: AbortController;
  result: Promise<Response | null>;
  timer: ReturnType<typeof setTimeout>;
};
const requests = new Map<string, Job>();

function release(url: string, job: Job) {
  requests.delete(url);
  clearTimeout(job.timer);
}

export function startLineFiles(root: string, line: string, way?: string) {
  const code = routeFileCode(line);
  if (!code) return;
  const urls = [planUrl(root, code)];
  if (way === 'G' || way === 'D') urls.push(roadUrl(root, line + '_' + preferredWay(way) + '_D0'));
  for (const [url, job] of requests) {
    if (urls.includes(url)) continue;
    release(url, job);
    job.abort.abort();
  }
  for (const url of urls) {
    if (requests.has(url)) continue;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      requests.delete(url);
      abort.abort();
    }, 10000);
    const result = fetch(url, { signal: abort.signal }).catch(() => null);
    requests.set(url, { abort, result, timer });
  }
}

export async function lineFile(url: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const job = requests.get(url);
  if (!job) return fetch(url, { signal });
  release(url, job);
  signal.addEventListener('abort', () => job.abort.abort(), { once: true });
  const response = await job.result;
  signal.throwIfAborted();
  return response ?? fetch(url, { signal });
}
