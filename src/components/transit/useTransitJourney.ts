'use client';

import { useEffect, useState } from 'react';
import type { TransitItinerary } from '@/lib/transit/contracts';
import {
  advanceJourney, buildTransitJourney, describeJourneyStage, initialJourneyProgress,
  isJourneyPositionReliable, trackJourneyPosition,
} from '@/lib/transit/journey';
import type { TransitMapPosition } from './transit-explore-map';

interface ActiveJourney {
  itinerary: TransitItinerary;
  stages: ReturnType<typeof buildTransitJourney>;
  progress: typeof initialJourneyProgress;
  position: TransitMapPosition | null;
  status?: string;
}

const waitingForLocation = 'Konum alınıyor…';
const locationUnavailable = 'Konum alınamadı. Adımları düğmelerle ilerletebilirsiniz.';

export function useTransitJourney(itinerary: TransitItinerary | null) {
  const [run, setRun] = useState<ActiveJourney | null>(null);
  const active = run?.itinerary === itinerary ? run : null;
  const description = active ? describeJourneyStage(active.stages, active.progress) : null;
  const trackingStages = active && !description?.complete ? active.stages : null;

  useEffect(() => {
    if (!trackingStages) return;
    let watch: number | undefined;
    let generation = 0;

    function stopWatching() {
      generation++;
      if (watch !== undefined) {
        navigator.geolocation.clearWatch(watch);
        watch = undefined;
      }
    }

    function watchWhileVisible() {
      stopWatching();
      if (!navigator.geolocation || document.visibilityState !== 'visible') return;
      const currentGeneration = generation;
      watch = navigator.geolocation.watchPosition(
        ({ coords: { latitude, longitude, accuracy } }) => {
          if (generation !== currentGeneration) return;
          const position = { latitude, longitude, accuracy };
          const reliable = isJourneyPositionReliable(position);
          setRun((current) => current?.stages === trackingStages ? {
            ...current,
            progress: trackJourneyPosition(trackingStages, current.progress, position),
            position: Number.isFinite(latitude) && Number.isFinite(longitude) ? position : null,
            status: reliable ? undefined : 'Konum doğruluğu düşük. Adımları düğmelerle ilerletebilirsiniz.',
          } : current);
        },
        ({ code }) => {
          if (generation !== currentGeneration) return;
          if (code === 1) stopWatching();
          setRun((current) => current?.stages === trackingStages ? {
            ...current,
            status: code === 1 ? 'Konum izni kapalı. Adımları düğmelerle ilerletebilirsiniz.' : locationUnavailable,
          } : current);
        },
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 },
      );
    }

    watchWhileVisible();
    document.addEventListener('visibilitychange', watchWhileVisible);
    return () => {
      document.removeEventListener('visibilitychange', watchWhileVisible);
      stopWatching();
    };
  }, [trackingStages]);

  function start() {
    if (!itinerary) return;
    const stages = buildTransitJourney(itinerary);
    if (stages.length) setRun({
      itinerary, stages, progress: initialJourneyProgress, position: null,
      status: navigator.geolocation ? waitingForLocation : locationUnavailable,
    });
  }

  function changeStage(direction: 'next' | 'back') {
    setRun((current) => current && current.itinerary === itinerary ? {
      ...current, progress: advanceJourney(current.stages, current.progress, direction),
    } : current);
  }

  return {
    description,
    status: description?.complete ? undefined : active?.status,
    position: active?.position ?? null,
    start,
    stop: () => setRun(null),
    back: () => changeStage('back'),
    advance: () => changeStage('next'),
  };
}
