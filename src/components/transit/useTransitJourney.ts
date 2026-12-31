'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Coordinate, TransitItinerary } from '@/lib/transit/contracts';
import { createLiveJourneySnapshot } from '@/lib/transit/live-journey-snapshot';
import type { LiveJourneyPosition } from '@/lib/transit/live-journey';
import {
  advanceJourney, buildTransitJourney, describeJourneyStage, initialJourneyProgress,
} from '@/lib/transit/journey';
import { getJourneyAlightingChoices, joinRemainingJourney, replaceJourneyAlighting,
  type AlightingDirection, type JourneyAlightingChange } from '@/lib/transit/journey-alighting';

import { followJourney, followTarget, freshPosition, plausibleFix, usesStations, type JourneyTracking } from '@/lib/transit/journey-follow';

interface ActiveJourney extends JourneyTracking {
  source: TransitItinerary;
  shareKey: symbol;
  itinerary: TransitItinerary;
  stages: ReturnType<typeof buildTransitJourney>;
  retryable?: boolean;
  position: LiveJourneyPosition | null;
  status?: string;
  alighting?: JourneyAlightingChange;
  rerouteStatus?: 'loading' | 'error';
  firstAvailableStage: number;
}

const waitingForLocation = 'Konum alınıyor…';
const locationUnavailable = 'Konum alınamadı. Adımları düğmelerle ilerletebilirsiniz.';

type RequestRemainingRoute = (origin: Coordinate, signal: AbortSignal) => Promise<TransitItinerary>;

function currentRide(run: ActiveJourney) {
  const stage = run.stages[run.progress.stageIndex];
  if (!stage) return null;
  const stepIndex = stage.stepIndex + (stage.kind === 'walk' ? 1 : 0);
  const change = run.alighting?.stepIndex === stepIndex ? run.alighting : undefined;
  const original = change?.original.steps[stepIndex] ?? (stage.kind === 'walk' ? stage.nextRide : stage.ride);
  return original?.kind === 'ride' ? { original, change, stage, stepIndex } : null;
}

function journeyDescription(run: ActiveJourney) {
  const description = describeJourneyStage(run.stages, run.progress);
  if (run.rerouteStatus) {
    return { ...description, canGoBack: false,
      title: run.rerouteStatus === 'loading' ? 'Kalan rota hesaplanıyor…' : 'Kalan rota alınamadı',
      detail: run.rerouteStatus === 'loading' ? 'Seçtiğin iniş durağından devam ediliyor.' : 'Seçtiğin iniş durağından tekrar deneyebilirsin.',
      advanceLabel: run.rerouteStatus === 'loading' ? 'Hesaplanıyor…' : 'Tekrar dene' };
  }

  const ride = currentRide(run);
  const alightingChoices = ride ? getJourneyAlightingChoices(ride.original, run.progress.rideStopIndex, ride.change?.direction) : undefined;
  return { ...description, canGoBack: run.progress.stageIndex > run.firstAvailableStage, alightingChoices };
}

export function useTransitJourney(itinerary: TransitItinerary | null, requestRemainingRoute: RequestRemainingRoute) {
  const [refresh, setRefresh] = useState(0);
  const [run, setRun] = useState<ActiveJourney | null>(null);
  const rerouteRequest = useRef<AbortController | null>(null);
  const active = run?.source === itinerary ? run : null;
  const description = active ? journeyDescription(active) : null;
  const target = useMemo(() => active && !active.rerouteStatus
    ? followTarget(active.stages[active.progress.stageIndex], active.progress, active.position)
    : undefined, [active]);
  const trackingSource = active && !description?.complete ? active.source : null;
  function getShareSnapshot() {
    if (!active) return null;
    const stage = active.stages[active.progress.stageIndex];
    if (!stage) return null;
    const current = journeyDescription(active);
    return createLiveJourneySnapshot(active.itinerary, {
      stage: active.rerouteStatus ? 'replanning' : stage.kind,
      stepIndex: stage.stepIndex, rideStopIndex: active.progress.rideStopIndex,
      title: current.title, detail: current.detail,
      nextLine: stage.kind === 'walk' ? stage.nextRide?.lineCode : stage.kind === 'board' ? stage.ride.lineCode : undefined,
      destination: active.alighting?.original.keyPoints.find(({ role }) => role === 'destination'),
      position: active.position,
    });
  }

  useEffect(() => () => {
    rerouteRequest.current?.abort();
    rerouteRequest.current = null;
  }, [itinerary]);

  useEffect(() => {
    if (!trackingSource) return;
    let watch: number | undefined;
    let generation = 0;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attemptedFallback = false;
    let lastFix = 0;
    let previous: LiveJourneyPosition | null = null;
    function stopWatching() {
      generation++;
      clearTimeout(expiry);
      clearTimeout(retry);
      if (watch !== undefined) {
        navigator.geolocation.clearWatch(watch);
        watch = undefined;
      }
    }
    function unavailable(status: string, retryable = true, signalLost = true) {
      previous = null;
      setRun((current) => {
        if (!current || current.source !== trackingSource) return current;
        const stage = current.stages[current.progress.stageIndex];
        const rail = signalLost && stage && stage.kind !== 'walk' && usesStations(stage.ride.mode);
        const sample = rail && stage.kind === 'board' ? current.sample : undefined;
        const last = rail && stage.kind === 'ride' && stage.ride.stops?.[current.progress.rideStopIndex];
        return { ...current, position: null, sample, retryable,
          status: last ? status + ' Son takip edilen istasyon · ' + last.name : status };
      });
    }

    function watchWhileVisible() {
      stopWatching();
      lastFix = 0;
      attemptedFallback = false;
      if (document.visibilityState !== 'visible') {
        unavailable(waitingForLocation, false, false);
        return;
      }
      if (!navigator.geolocation) return unavailable(locationUnavailable);
      const token = generation;
      const receive = ({ coords: { latitude, longitude, accuracy }, timestamp }: GeolocationPosition) => {
        if (generation !== token) return;
        const now = Date.now();
        const position = { latitude, longitude, accuracy, recordedAt: Math.trunc(timestamp) };
        if (position.recordedAt <= lastFix && lastFix) return;
        if (!freshPosition(position, now)) {
          if (lastFix && now - lastFix < 30000) return;
          unavailable('Konum net değil. GPS sinyali iyileşince takip devam edecek.');
          return;
        }
        if (!plausibleFix(previous, position)) return;
        previous = position;
        lastFix = position.recordedAt;
        attemptedFallback = false;
        clearTimeout(expiry);
        clearTimeout(retry);
        expiry = setTimeout(() => {
          if (token === generation) unavailable('Konum güncellenmedi. Sinyal bekleniyor.');
        }, Math.max(0, 30000 - (now - lastFix)));
        setRun((current) => {
          if (current?.source !== trackingSource) return current;
          const ride = currentRide(current)?.original;
          const next = ride?.alightingOptions?.next?.point;
          const trackingStops = ride?.stops && next?.stopId
            ? [...ride.stops, { stopId: next.stopId, name: next.name, coordinate: next.coordinate }] : ride?.stops;
          const tracking = current.rerouteStatus ? {} : followJourney(current.stages, current, position, trackingStops, current.alighting?.needsReroute);
          return { ...current, ...tracking, position, status: undefined, retryable: false };
        });
      };
      const failed = ({ code }: Pick<GeolocationPositionError, 'code'>) => {
        if (generation !== token) return;
        if (code === 1) {
          stopWatching();
          unavailable('Konum izni kapalı. İzin verene kadar adımları elle ilerletebilirsin.', true, false);
          return;
        }
        if (lastFix && Date.now() - lastFix < 30000) return;
        if (attemptedFallback) return unavailable(locationUnavailable);
        attemptedFallback = true;
        unavailable('Konum yeniden aranıyor…');
        retry = setTimeout(() => {
          if (token !== generation) return;
          try {
            navigator.geolocation.getCurrentPosition(receive, failed, { enableHighAccuracy: false, maximumAge: 5000, timeout: 12000 });
          } catch { failed({code: 2}); }
        }, 1200);
      };
      try {
        watch = navigator.geolocation.watchPosition(receive, failed,
          { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
      } catch { failed({code: 2}); }
    }

    watchWhileVisible();
    document.addEventListener('visibilitychange', watchWhileVisible);
    return () => {
      document.removeEventListener('visibilitychange', watchWhileVisible);
      stopWatching();
    };
  }, [trackingSource, refresh]);

  function retryLocation() {
    setRun((current) => current && { ...current, status: waitingForLocation, retryable: false, sample: undefined, position: null });
    setRefresh((value) => value + 1);
  }

  function stop() {
    rerouteRequest.current?.abort();
    rerouteRequest.current = null;
    setRun(null);
  }

  function start() {
    if (!itinerary) return;
    rerouteRequest.current?.abort();
    rerouteRequest.current = null;
    const stages = buildTransitJourney(itinerary);
    if (stages.length) setRun({
      source: itinerary, shareKey: Symbol(), itinerary, stages, progress: initialJourneyProgress, position: null, firstAvailableStage: 0,
      status: navigator.geolocation ? waitingForLocation : locationUnavailable,
    });
  }

  function changeStage(direction: 'next' | 'back') {
    setRun((current) => {
      if (!current || current.source !== itinerary || current.rerouteStatus
        || (direction === 'back' && current.progress.stageIndex <= current.firstAvailableStage)) return current;
      return { ...current, sample: undefined, progress: advanceJourney(current.stages, current.progress, direction) };
    });
  }

  function changeAlighting(direction: AlightingDirection) {
    setRun((current) => {
      if (!current || current.source !== itinerary || current.rerouteStatus) return current;
      const ride = currentRide(current);
      if (!ride) return current;
      const target = getJourneyAlightingChoices(ride.original, current.progress.rideStopIndex, ride.change?.direction)[direction]?.target;
      if (!target) return current;
      const original = ride.change?.original ?? current.itinerary;
      if (target === 'original') return { ...current, itinerary: original, stages: buildTransitJourney(original), alighting: undefined };

      const adjusted = replaceJourneyAlighting(original, ride.stepIndex, target);
      return adjusted ? { ...current, itinerary: adjusted.itinerary, stages: buildTransitJourney(adjusted.itinerary), alighting: adjusted.change } : current;
    });
  }

  async function advance() {
    const ride = active && currentRide(active);
    if (description?.advanceDisabled) return;
    if (!active || ride?.stage.kind !== 'ride' || !ride.change?.needsReroute) {
      changeStage('next');
      return;
    }
    if (rerouteRequest.current) return;
    const controller = new AbortController();
    rerouteRequest.current = controller;
    const selectedItinerary = active.itinerary;
    const stepIndex = ride.stage.stepIndex;
    setRun((current) => current?.itinerary === selectedItinerary ? { ...current, rerouteStatus: 'loading' } : current);
    try {
      const remaining = await requestRemainingRoute(ride.stage.ride.alight.coordinate, controller.signal);
      if (controller.signal.aborted) return;
      setRun((current) => {
        if (current?.itinerary !== selectedItinerary) return current;
        const updated = joinRemainingJourney(selectedItinerary, stepIndex, remaining);
        const stages = buildTransitJourney(updated);
        const progress = advanceJourney(stages, current.progress, 'next');
        return { ...current, itinerary: updated, stages, progress, sample: undefined, firstAvailableStage: progress.stageIndex,
          alighting: undefined, rerouteStatus: undefined };
      });
    } catch {
      if (controller.signal.aborted) return;
      setRun((current) => current?.itinerary === selectedItinerary ? { ...current, rerouteStatus: 'error' } : current);
    } finally {
      if (rerouteRequest.current === controller) rerouteRequest.current = null;
    }
  }

  return {
    description,
    itinerary: active?.itinerary ?? null,
    replanning: active?.rerouteStatus === 'loading',
    status: description?.complete || active?.rerouteStatus ? undefined : active?.status ?? (active?.alighting?.needsReroute
      ? 'İndikten sonra kalan rota bu duraktan yeniden hesaplanacak.' : undefined),
    position: trackingSource ? active?.position ?? null : null,
    target,
    stage: active && !active.rerouteStatus ? active.stages[active.progress.stageIndex] : undefined,
    nextStage: active && !active.alighting?.needsReroute ? active.stages[active.progress.stageIndex + 1] : undefined,
    progress: active?.progress ?? initialJourneyProgress,
    retryLocation: trackingSource && active?.retryable ? retryLocation : undefined,
    shareSource: trackingSource ? active?.shareKey ?? null : null,
    getShareSnapshot,
    start,
    stop,
    back: () => changeStage('back'),
    advance,
    changeAlighting,
  };
}
