'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { RoadPath } from '@/lib/maps/road';
import type { Coordinate, TransitItinerary, TransitLeg } from '@/lib/transit/contracts';
import { haversineDistanceMeters } from '@/lib/transit/distance';
import { isJourneyPositionReliable } from '@/lib/transit/journey';
import { matchWalkingTurn, walkLocation, type JourneyWalk } from '@/lib/transit/journey-walk';
import type { LiveJourneyPosition } from '@/lib/transit/live-journey';

interface WalkResult {
  leg: JourneyWalk;
  google: boolean;
  path: RoadPath | null;
}

async function fetchWalk(origin: Coordinate, destination: Coordinate, google: boolean, signal: AbortSignal): Promise<RoadPath | null> {
  try {
    const response = await fetch('/api/maps/path', {
      method: 'POST', signal, cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin, destination, mode: 'walking', google, guidance: true }),
    });
    if (!response.ok) return null;
    const data: RoadPath = await response.json();
    return data.provider === (google ? 'google' : 'mapbox') && Array.isArray(data.coordinates)
      && data.coordinates.length >= 2 ? data : null;
  } catch {
    return null;
  }
}

// Only the selected transit itinerary needs street geometry. Reuse its directions
// through boarding and transfers without storing personal paths on the device.
export function usePlannedWalks(itinerary: TransitItinerary | null, google: boolean) {
  const [loaded, setLoaded] = useState<{
    itinerary: TransitItinerary; google: boolean; paths: Map<JourneyWalk, RoadPath | null>;
  }>();
  useEffect(() => {
    if (!itinerary) return;
    const controller = new AbortController();
    const paths = new Map<JourneyWalk, RoadPath | null>();
    const timer = window.setTimeout(() => {
      for (const leg of itinerary.steps) {
        if (leg.kind !== 'walk' || leg.geometryQuality !== 'approximate') continue;
        const origin = leg.geometry[0];
        const target = leg.geometry.at(-1);
        if (!origin || !target || leg.distanceMeters <= 0) continue;
        void fetchWalk(origin, target, google, controller.signal).then(path => {
          if (controller.signal.aborted) return;
          paths.set(leg, path);
          setLoaded({ itinerary, google, paths: new Map(paths) });
        });
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [itinerary, google]);
  return itinerary && loaded?.itinerary === itinerary && loaded.google === google ? loaded.paths : undefined;
}

export function useJourneyWalk(step: TransitLeg | undefined, position: LiveJourneyPosition | null, google: boolean,
  planned?: Map<JourneyWalk, RoadPath | null>) {
  const leg = step?.kind === 'walk' ? step : null;
  // Keep the assessed street geometry through GPS fixes and map changes.
  // A generic directions request here can silently route back onto stairs.
  const assessed = useMemo<RoadPath | undefined>(() => leg?.mobility ? {
    provider: 'osm', coordinates: leg.geometry, turns: leg.mobility.turns,
    meters: leg.distanceMeters, seconds: leg.durationMinutes * 60, warnings: [],
  } : undefined, [leg]);
  const plannedPath = assessed ?? (leg && planned?.get(leg));
  const pending = leg?.geometryQuality === 'approximate' && leg.distanceMeters > 0 && plannedPath === undefined;
  const [result, setResult] = useState<WalkResult>();
  const [preview, setPreview] = useState<{ path: RoadPath; index: number; liveIndex: number }>();
  const onFix = useRef<((fix: LiveJourneyPosition) => void) | null>(null);

  useEffect(() => {
    const origin = leg?.geometry[0];
    const destination = leg?.geometry.at(-1);
    if (!leg || !origin || !destination || pending || leg.mobility) return;
    let controller: AbortController | undefined;
    let path = plannedPath;
    let requestedAt = Date.now();
    let usedLocation = false;

    const request = async (start: Coordinate, fromLocation: boolean) => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      requestedAt = Date.now();
      usedLocation = fromLocation;
      const data = await fetchWalk(start, destination, google, signal);
      if (signal.aborted) return;
      path = data;
      setResult({ leg, google, path });
    };

    // Give GPS a moment, but still offer the planned walk if permission is denied.
    const timer = plannedPath ? undefined : window.setTimeout(() => void request(origin, false), 650);
    onFix.current = (fix) => {
      const point = walkLocation(leg, fix, Date.now());
      if (!point) return;
      clearTimeout(timer);
      // Only the first valid fix may replace the planned origin. Ordinary progress
      // along the route never needs another directions request.
      if ((!plannedPath && !controller) || (!usedLocation && haversineDistanceMeters(point, origin) > 25)) {
        void request(point, true);
      } else if (path?.turns?.length && Date.now() - requestedAt > 45_000 && matchWalkingTurn(path, point).distance > 60) {
        void request(point, true);
      }
      usedLocation = true;
    };
    return () => {
      onFix.current = null;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [leg, google, plannedPath, pending]);

  useEffect(() => {
    if (position) onFix.current?.(position);
  }, [position, leg, google, plannedPath, pending]);

  if (!leg) return null;
  const path = result?.leg === leg && result.google === google ? result.path : plannedPath;
  const turns = path?.turns;
  const match = position && isJourneyPositionReliable(position) && turns?.length && path
    ? matchWalkingTurn(path, [position.latitude, position.longitude]) : null;
  const live = match && match.distance <= 50 ? match : null;
  const liveIndex = live?.index ?? 0;
  const index = preview && preview.path === path && preview.liveIndex === liveIndex ? preview.index : liveIndex;
  const turn = turns?.[index];
  return {
    path, index, turn, liveIndex, tracking: !!live, liveMeters: live?.meters,
    meters: live && index === liveIndex ? live.meters : turn?.meters,
    select: (next: number) => {
      if (path && turns?.[next]) setPreview({ path, index: next, liveIndex });
    },
  };
}

export type JourneyWalkGuide = NonNullable<ReturnType<typeof useJourneyWalk>>;
