'use client';

import { useEffect, useRef, useState } from 'react';
import type { RoadPath } from '@/lib/maps/road';
import type { Coordinate, TransitLeg } from '@/lib/transit/contracts';
import { haversineDistanceMeters } from '@/lib/transit/distance';
import { isJourneyPositionReliable } from '@/lib/transit/journey';
import { matchWalkingTurn, walkLocation, type JourneyWalk } from '@/lib/transit/journey-walk';
import type { LiveJourneyPosition } from '@/lib/transit/live-journey';

interface WalkResult {
  leg: JourneyWalk;
  google: boolean;
  path: RoadPath | null;
}

export function useJourneyWalk(step: TransitLeg | undefined, position: LiveJourneyPosition | null, google: boolean) {
  const leg = step?.kind === 'walk' ? step : null;
  const [result, setResult] = useState<WalkResult>();
  const [preview, setPreview] = useState<{ path: RoadPath; index: number; liveIndex: number }>();
  const onFix = useRef<((fix: LiveJourneyPosition) => void) | null>(null);

  useEffect(() => {
    const origin = leg?.geometry[0];
    const destination = leg?.geometry.at(-1);
    if (!leg || !origin || !destination) return;
    let controller: AbortController | undefined;
    let path: RoadPath | undefined;
    let requestedAt = 0;
    let usedLocation = false;

    const request = async (start: Coordinate, fromLocation: boolean) => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      requestedAt = Date.now();
      usedLocation = fromLocation;
      try {
        const response = await fetch('/api/maps/path', {
          method: 'POST', signal, cache: 'no-store', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ origin: start, destination, mode: 'walking', google, guidance: true }),
        });
        if (!response.ok) throw new Error('walking');
        const data: RoadPath = await response.json();
        if (signal.aborted) return;
        if (data.provider !== (google ? 'google' : 'mapbox') || !Array.isArray(data.coordinates) || data.coordinates.length < 2) throw new Error('path');
        path = data;
        setResult({ leg, google, path });
      } catch {
        if (!signal.aborted) setResult({ leg, google, path: null });
      }
    };

    // Give GPS a moment, but still offer the planned walk if permission is denied.
    const timer = window.setTimeout(() => void request(origin, false), 650);
    onFix.current = (fix) => {
      const point = walkLocation(leg, fix, Date.now());
      if (!point) return;
      clearTimeout(timer);
      // Only the first valid fix may replace the planned origin. Ordinary progress
      // along the route never needs another directions request.
      if (!controller || (!usedLocation && haversineDistanceMeters(point, origin) > 25)) {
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
  }, [leg, google]);

  useEffect(() => {
    if (position) onFix.current?.(position);
  }, [position, leg, google]);

  if (!leg) return null;
  const path = result?.leg === leg && result.google === google ? result.path : undefined;
  const turns = path?.turns;
  const match = position && isJourneyPositionReliable(position) && turns?.length && path
    ? matchWalkingTurn(path, [position.latitude, position.longitude]) : null;
  const live = match && match.distance <= 50 ? match : null;
  const liveIndex = live?.index ?? 0;
  const index = preview && preview.path === path && preview.liveIndex === liveIndex ? preview.index : liveIndex;
  const turn = turns?.[index];
  return {
    path, index, turn, liveIndex, tracking: !!live,
    meters: live && index === liveIndex ? live.meters : turn?.meters,
    select: (next: number) => {
      if (path && turns?.[next]) setPreview({ path, index: next, liveIndex });
    },
  };
}

export type JourneyWalkGuide = NonNullable<ReturnType<typeof useJourneyWalk>>;
