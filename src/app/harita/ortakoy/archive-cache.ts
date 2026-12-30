import type { Source, RangeResponse } from 'pmtiles';

// Cache only compressed byte ranges of a single, immutable local map snapshot.
// MapLibre can evict decoded tiles without losing a recent neighbourhood.
export function cacheArchive(source: Source, maxBytes = 4 * 1024 * 1024, maxEntries = 192): Source {
  const reader = coalesceRanges(source);
  const ranges = new Map<string, RangeResponse>();
  let bytes = 0;
  return {
    getKey: () => source.getKey(),
    async getBytes(offset, length, signal, etag) {
      signal?.throwIfAborted();
      const key = JSON.stringify([etag, offset, length]);
      const hit = ranges.get(key);
      if (hit) {
        ranges.delete(key);
        ranges.set(key, hit);
        // PMTiles may transfer buffers to a worker.
        return { ...hit, data: hit.data.slice(0) };
      }
      const result = await reader.getBytes(offset, length, signal, etag);
      signal?.throwIfAborted();
      if (result.data.byteLength !== length || length > maxBytes || maxEntries < 1 || ranges.has(key))
        return result;
      while (bytes + length > maxBytes || ranges.size >= maxEntries) {
        const oldest = ranges.keys().next().value;
        if (oldest === undefined) break;
        bytes -= ranges.get(oldest)!.data.byteLength;
        ranges.delete(oldest);
      }
      ranges.set(key, { ...result, data: result.data.slice(0) });
      bytes += length;
      return result;
    },
  };
}

type RequestPart = {
  start: number;
  end: number;
  signal?: AbortSignal;
  resolve: (result: RangeResponse) => void;
  reject: (reason: unknown) => void;
};

// PMTiles stores nearby tiles sequentially. Merge adjacent reads before they
// reach fetch. Keep the cache outside this layer so every original tile stays
// independently reusable, even if the next viewport has different neighbours.
function coalesceRanges(source: Source): Source {
  const pending = new Map<string | undefined, RequestPart[]>();
  const limit = 96 * 1024;

  async function send(parts: RequestPart[], start: number, end: number, etag?: string) {
    const controller = new AbortController();
    const cancel = () => {
      if (parts.every((p) => p.signal?.aborted)) controller.abort();
    };
    const listeners = parts.map((part) => {
      const abort = () => {
        part.reject(part.signal?.reason);
        cancel();
      };
      part.signal?.addEventListener('abort', abort, { once: true });
      return abort;
    });
    try {
      const result = await source.getBytes(start, end - start, controller.signal, etag);
      if (parts.length > 1 && result.data.byteLength !== end - start) throw Error('Incomplete PMTiles range');
      for (const part of parts) {
        if (part.signal?.aborted) continue;
        part.resolve(
          parts.length === 1
            ? result
            : { ...result, data: result.data.slice(part.start - start, part.end - start) },
        );
      }
    } catch (error) {
      for (const part of parts) part.reject(error);
    } finally {
      parts.forEach((part, i) => part.signal?.removeEventListener('abort', listeners[i]));
    }
  }

  function flush(etag?: string) {
    const queue = pending.get(etag)!;
    pending.delete(etag);
    const active = queue
      .filter((part) => {
        if (!part.signal?.aborted) return true;
        part.reject(part.signal.reason);
        return false;
      })
      .sort((a, b) => a.start - b.start);
    for (let i = 0; i < active.length;) {
      const first = active[i++];
      let end = first.end;
      const parts = [first];
      while (
        i < active.length &&
        active[i].start <= end &&
        Math.max(end, active[i].end) - first.start <= limit
      ) {
        const next = active[i++];
        parts.push(next);
        end = Math.max(end, next.end);
      }
      void send(parts, first.start, end, etag);
    }
  }
  return {
    getKey: () => source.getKey(),
    getBytes(start, length, signal, etag) {
      return new Promise<RangeResponse>((resolve, reject) => {
        let queue = pending.get(etag);
        if (!queue) {
          queue = [];
          pending.set(etag, queue);
          setTimeout(() => flush(etag), 4);
        }
        queue.push({ start, end: start + length, signal, resolve, reject });
      });
    },
  };
}
