'use client';

import { useMemo, useState } from 'react';
import { useParking } from '@/components/parking/useParking';
import { parkingMapPoint } from '@/lib/parking';
import { TRANSIT_POINT_LAYERS, type TransitExplorePoint } from './transit-explore-map';

const empty: TransitExplorePoint[] = [];

export function useParkingLayer(initiallyEnabled = false, drivingOnly = false) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const query = useParking(enabled);
  const lots = query.data?.lots;
  const points = useMemo(() => enabled && lots ? lots.map(lot => ({
    ...parkingMapPoint(lot), drivingOnly,
  })) : empty, [enabled, lots, drivingOnly]);
  return {
    layer: 'parking' as const, label: TRANSIT_POINT_LAYERS.parking.label, enabled, points,
    status: lots ? 'ready' : query.isError ? 'error' : 'loading',
    toggle: () => setEnabled(value => !value),
    retry: () => { void query.refetch(); },
  };
}
