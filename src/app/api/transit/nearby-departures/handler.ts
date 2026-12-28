import type { HourCache, HourSource } from '../../../../lib/transit/stop-hours.ts';
import { getNearbyDepartures } from '../../../../lib/transit/nearby-departures.ts';
import type { NearbyDeparturesResponse } from '../../../../lib/transit/nearby-departures-contract.ts';
import { canonicalizeRouteCoordinates } from '../../../../lib/transit/route-search-area.ts';
import { TransitSnapshotError } from '../../../../lib/transit/snapshot-source.ts';
import type { IettAlertsResult } from '../../../../services/iett-alerts.ts';
import { loadIettStaticStop } from '../../../../lib/iett-static/source.ts';

const coordinatePattern = /^-?\d{1,3}(?:\.\d{1,12})?$/u;
const timeoutMs = 25_000;
const ndjsonType = 'application/x-ndjson';
const encoder = new TextEncoder();
const encodeLine = (body: unknown) => encoder.encode(JSON.stringify(body) + '\n');

function acceptsNdjson(request: Request): boolean {
  return (request.headers.get('accept') ?? '').toLowerCase().split(',').some((entry) => {
    const [type, ...parameters] = entry.split(';');
    return type.trim() === ndjsonType && !parameters.some((part) => /^\s*q\s*=\s*0(?:\.0*)?\s*$/u.test(part));
  });
}

// Shared static data and alert fetches can outlive a request. Stop waiting for them on timeout or disconnect.
function withAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

interface StopLookup {
  data: { YKOORDINATI: number; XKOORDINATI: number } | null;
  lineCodes?: readonly string[];
}

async function lookupStaticStop(code: string): Promise<StopLookup> {
  const stop = await loadIettStaticStop(code);
  return { data: stop?.data.stop ?? null, lineCodes: stop?.data.lines.map((line) => line.hatKodu) };
}

export function createNearbyDeparturesHandler(now = () => new Date(), lookupStop: (code: string) => Promise<StopLookup> = lookupStaticStop,
  loadAlerts?: () => Promise<IettAlertsResult>, hourCache?: HourCache) {
  return async function GET(request: Request): Promise<Response> {
    const { searchParams } = new URL(request.url);
    const codes = searchParams.getAll('stopCode');
    if (codes.length > 1 || (codes.length === 1 && !/^\d{1,12}$/u.test(codes[0]))) {
      return json({ error: 'Durak kodu geçersiz.' }, 400);
    }
    const [stopCode] = codes;
    const byStopCode = stopCode && !searchParams.has('lat') && !searchParams.has('lng');
    const [latitude, longitude] = ['lat', 'lng'].map((key) => {
      const values = searchParams.getAll(key);
      return values.length === 1 && coordinatePattern.test(values[0]) ? Number(values[0]) : NaN;
    });
    let point = canonicalizeRouteCoordinates(latitude, longitude);
    if (!point && !byStopCode) return json({ error: 'Yalnızca İstanbul çevresindeki konumlarda sefer aranabilir.' }, 400);

    const groupDirections = Boolean(byStopCode && searchParams.get('scope') === 'directions');
    const streaming = byStopCode && acceptsNdjson(request);
    const started = performance.now();
    const timings: string[] = [];
    const sources: HourSource[] = [];
    const hourHeaders = (): Record<string, string> => sources.length ? { 'X-Stop-Hours': sources.join(',') } : {};
    let stage: 'stop' | 'schedule' | 'cancellations' = 'stop';
    let stageStart = started;
    function mark(next?: 'schedule' | 'cancellations') {
      const end = performance.now();
      timings.push(`${stage};dur=${Math.round(end - stageStart)}`);
      if (next) stage = next;
      stageStart = end;
    }
    function ndjson(body: BodyInit, status = 200) {
      return new Response(body, { status, headers: {
        'Content-Type': ndjsonType + '; charset=utf-8',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Accel-Buffering': 'no',
        ...hourHeaders(),
        'Server-Timing': timings.join(', '),
        Vary: 'Accept',
      } });
    }
    function result(body: unknown, status = 200) {
      mark();
      if (streaming) return ndjson(encodeLine(body), status);
      const response = json(body, status);
      response.headers.set('Server-Timing', timings.join(', '));
      if (sources.length) response.headers.set('X-Stop-Hours', sources.join(','));
      return response;
    }
    const deadline = AbortSignal.timeout(timeoutMs);
    const reader = new AbortController();
    const signal = AbortSignal.any([request.signal, deadline, reader.signal]);
    function failure(error: unknown) {
      if (!request.signal.aborted && !reader.signal.aborted) {
        console.warn('Yakındaki seferler alınamadı', {
          reason: deadline.aborted ? 'TIMEOUT' : error instanceof TransitSnapshotError ? error.code : 'LOOKUP_FAILED',
          elapsedMs: Math.round(performance.now() - started),
          lookup: byStopCode ? 'stop' : 'nearby',
        });
      }
      return { error: 'Yakındaki seferler şu anda alınamıyor.' };
    }
    try {
      signal.throwIfAborted();
      let lineCodes: readonly string[] | undefined;
      if (byStopCode) {
        const { data, lineCodes: passing } = await withAbort(lookupStop(stopCode), signal);
        signal.throwIfAborted();
        if (hourCache) timings.push(`catalog;dur=${Math.round(performance.now() - started)}`);
        if (!data) return result({ stops: [] });
        point = canonicalizeRouteCoordinates(data.YKOORDINATI, data.XKOORDINATI);
        lineCodes = passing;
      }
      if (!point) throw new Error('Durak konumu doğrulanamadı.');
      let onScheduled: ((board: NearbyDeparturesResponse) => void) | undefined;
      const preview = streaming && loadAlerts
        ? new Promise<NearbyDeparturesResponse & { pending: true }>((resolve) => {
          onScheduled = (board) => resolve({ ...board, pending: true });
        }) : null;
      const hours = byStopCode && hourCache ? { cache: hourCache, report: (source: HourSource) => sources.push(source) } : undefined;
      const final = withAbort(getNearbyDepartures(point, now(), signal, stopCode, loadAlerts, lineCodes, mark, onScheduled, hours, groupDirections), signal);
      if (!preview) return result(await final);
      // Wait for validated rows before committing HTTP 200. Empty boards and early failures need just one line.
      const first = await Promise.race([preview, final]);
      signal.throwIfAborted();
      if (!('pending' in first)) return result(first);
      // Only completed stages can be sent in the headers of a streaming response.
      return ndjson(new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(encodeLine(first));
          const checked = await final.catch(failure);
          if (reader.signal.aborted) return;
          controller.enqueue(encodeLine(checked));
          controller.close();
        },
        cancel() { reader.abort(); },
      }));
    } catch (error) {
      return result(failure(error), 503);
    }
  };
}
