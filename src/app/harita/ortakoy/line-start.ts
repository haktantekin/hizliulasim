// One in-flight request for a real "Haritada Gör" navigation. Never prefetch
// on link visibility or store a feed in the route cache or browser storage.
export const vehicleUrl = (code: string) => '/api/iett/konum?hatKodu=' + encodeURIComponent(code);
const getFeed = (url: string, signal: AbortSignal) =>
  fetch(url, { credentials: 'same-origin', cache: 'no-store', signal });

let pending: {
  session: object;
  url: string;
  controller: AbortController;
  result: Promise<Response | null>;
  timer: ReturnType<typeof setTimeout>;
  expires: number;
} | undefined;

export function startLineFeed(session: object, line: string) {
  if (!/^[A-Z0-9-]{1,16}$/.test(line)) return;
  if (pending) {
    clearTimeout(pending.timer);
    pending.controller.abort();
  }
  const url = vehicleUrl(line);
  const controller = new AbortController();
  const expires = Date.now() + 8000;
  const timer = setTimeout(() => {
    if (pending?.controller === controller) pending = undefined;
    controller.abort();
  }, 8000);
  pending = { session, url, controller, expires, timer, result: getFeed(url, controller.signal).catch(() => null) };
}

export async function requestLineFeed(url: string, signal: AbortSignal, session?: object) {
  signal.throwIfAborted();
  const item = pending;
  if (!item || !session || item.session !== session || item.url !== url) return getFeed(url, signal);
  pending = undefined;
  clearTimeout(item.timer);
  if (Date.now() >= item.expires) {
    item.controller.abort();
    return getFeed(url, signal);
  }
  // Transfer cancellation to the map until its response body has been read.
  signal.addEventListener('abort', () => item.controller.abort(), { once: true });
  const response = await item.result;
  signal.throwIfAborted();
  return response ?? getFeed(url, signal);
}
