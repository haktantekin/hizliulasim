import type { TransitBoardingPoint, TransitItinerary } from './contracts.ts';
import { buildTransitJourney } from './journey.ts';

export const offlineTransitRouteUrl = '/yol-tarifi/cevrimdisi.html';
export const offlineTransitRouteChangeEvent = 'offline-transit-route-change';

const storageKey = 'hizliulasim:offline-transit-route:v1';
const cacheName = 'hizliulasim:offline-transit:v1';
const viewerAssets = [offlineTransitRouteUrl, '/yol-tarifi/cevrimdisi.js'];
const workerUrl = '/yol-tarifi-offline-worker.js';

interface OfflineRouteInput {
  origin: string;
  destination: string;
  itinerary: TransitItinerary;
}

type OfflineStop = Pick<TransitBoardingPoint, 'name' | 'code'>;

type OfflineStep =
  | { kind: 'walk'; durationMinutes: number; target?: string }
  | { kind: 'ride'; lineCode: string; headsign?: string; board: OfflineStop; alight: OfflineStop; stopCount: number };

function copyStop({ name, code }: TransitBoardingPoint): OfflineStop {
  return { name: name.trim(), code: code?.trim() || undefined };
}

function getOfflineSteps({ destination, itinerary }: OfflineRouteInput): OfflineStep[] {
  return buildTransitJourney(itinerary).flatMap<OfflineStep>((stage) => {
    if (stage.kind === 'ride') return [];
    if (stage.kind === 'walk') {
      return [{
        kind: 'walk', durationMinutes: stage.durationMinutes,
        target: stage.nextRide?.board.name.trim() || stage.targetName?.trim() || (stage.final ? destination : undefined),
      }];
    }

    const { lineCode, headsign, stopCount, board, alight } = stage.ride;
    return [{ kind: 'ride', lineCode, headsign: headsign?.trim() || undefined, stopCount, board: copyStop(board), alight: copyStop(alight) }];
  });
}

function waitForActivation(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    function finish() {
      clearTimeout(timer);
      worker.removeEventListener('statechange', onStateChange);
      if (worker.state === 'activated') resolve();
      else reject(new Error('Offline viewer activation failed.'));
    }

    function onStateChange() {
      if (worker.state === 'activated' || worker.state === 'redundant') finish();
    }

    const timer = setTimeout(finish, 20_000);
    worker.addEventListener('statechange', onStateChange);
    onStateChange();
  });
}

export function hasOfflineTransitRoute(): boolean {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const route = raw && JSON.parse(raw);
    return route?.version === 1 && Array.isArray(route.steps) && route.steps.length > 0;
  } catch {
    return false;
  }
}

export async function saveOfflineTransitRoute(input: OfflineRouteInput): Promise<void> {
  const { origin, destination, itinerary } = input;
  const { durationMinutes, walkingMinutes, transferCount } = itinerary;
  const steps = getOfflineSteps(input);
  if (!steps.length || !navigator.serviceWorker || !window.caches) {
    throw new Error('Offline route storage is unavailable.');
  }

  const registration = await navigator.serviceWorker.register(workerUrl, { scope: '/' });
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) throw new Error('Offline viewer is unavailable.');
  await waitForActivation(worker);

  const cache = await window.caches.open(cacheName);
  const cached = await Promise.all(viewerAssets.map((path) => cache.match(path)));
  if (cached.some((response) => !response)) await cache.addAll(viewerAssets);

  window.localStorage.setItem(storageKey, JSON.stringify({
    version: 1, savedAt: new Date().toISOString(), origin, destination, durationMinutes, walkingMinutes, transferCount, steps,
  }));
  window.dispatchEvent(new Event(offlineTransitRouteChangeEvent));
}
