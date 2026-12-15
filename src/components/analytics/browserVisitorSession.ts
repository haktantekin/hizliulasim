type PageIdentity = { id: string | null; sequence: number | null };
type SharedIdentity = { id: string; sequence: number };

let sharedSession: Promise<SharedWorker | null> | undefined;
let documentId: string | null | undefined;
let documentSequence = 0;

function requestPage(worker: SharedWorker): Promise<SharedIdentity | null> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timeout = window.setTimeout(() => finish(null), 1_500);

    function finish(identity: SharedIdentity | null) {
      window.clearTimeout(timeout);
      worker.removeEventListener('error', workerFailed);
      port1.close();
      resolve(identity);
    }

    function workerFailed() {
      finish(null);
    }

    port1.onmessage = ({ data }: MessageEvent<SharedIdentity>) => {
      finish(typeof data?.id === 'string' && Number.isSafeInteger(data.sequence) ? data : null);
    };
    worker.addEventListener('error', workerFailed, { once: true });
    try {
      worker.port.postMessage('page', [port2]);
    } catch {
      port2.close();
      finish(null);
    }
  });
}

async function connectSharedSession(): Promise<SharedWorker | null> {
  if (typeof SharedWorker !== 'function' || typeof MessageChannel !== 'function') return null;
  try {
    const worker = new SharedWorker('/analytics-browser-session.js');
    if (await requestPage(worker)) return worker;
    worker.port.close();
  } catch {
    // A browser that blocks shared workers can still report a document-scoped visit.
  }
  return null;
}

export async function nextAnalyticsPageIdentity(): Promise<PageIdentity | null> {
  const worker = await (sharedSession ??= connectSharedSession());
  // Once a shared session is in use, don't create a second identity after a transient timeout.
  if (worker) return requestPage(worker);

  if (documentId === undefined) {
    try {
      documentId = globalThis.crypto?.randomUUID?.() ?? null;
    } catch {
      documentId = null;
    }
  }
  return { id: documentId, sequence: documentId === null ? null : ++documentSequence };
}
