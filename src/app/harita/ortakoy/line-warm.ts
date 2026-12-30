import type { Cell } from './line-camera';

type Data = ArrayBuffer | undefined;
type Read = (cell: Cell, signal: AbortSignal) => Promise<Data>;
type Pending = { controller: AbortController; data: Promise<Data> };

// Only the compressed archive cache survives a completed read. A real
// selection can adopt an in-flight warmup before React closes the list.
export function stopWarmup(read: Read) {
  const pending = new Map<string, Pending>();
  let cancel = () => {};

  function prime(cells: Cell[]) {
    cancel();
    let closed = false;
    const unique = [...new Map(cells.map((cell) => [cell.key, cell])).values()];
    const group = (blocks: boolean) =>
      unique.filter((cell) => cell.blocks === blocks).slice(0, blocks ? 6 : 4);
    async function fetchCell(cell: Cell) {
      const controller = new AbortController();
      const job = { controller, data: read(cell, controller.signal) };
      pending.set(cell.key, job);
      try {
        await job.data;
      } catch {
        // A failed prediction must not turn into a failed map.
      } finally {
        if (pending.get(cell.key) === job) pending.delete(cell.key);
      }
    }
    void Promise.all(group(false).map(fetchCell)).then(() => {
      if (!closed) for (const cell of group(true)) void fetchCell(cell);
    });
    cancel = () => {
      if (closed) return;
      closed = true;
      for (const item of pending.values()) item.controller.abort();
      pending.clear();
    };
    return cancel;
  }

  async function demand(cell: Cell, signal: AbortSignal) {
    signal.throwIfAborted();
    const job = pending.get(cell.key);
    if (!job) return read(cell, signal);
    pending.delete(cell.key);
    const abort = () => job.controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    try {
      return await job.data;
    } catch {
      signal.throwIfAborted();
      return read(cell, signal);
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
  return { prime, demand, cancel: () => cancel() };
}
