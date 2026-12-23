'use client';

import { useMemo, useState } from 'react';
import { useFuelStations } from '@/components/fuel/useFuelStations';
import { fuelMapPoint } from '@/lib/fuelStations';
import { TRANSIT_POINT_LAYERS, type TransitExplorePoint } from './transit-explore-map';

const empty: TransitExplorePoint[] = [];

export function useFuelLayer(initiallyEnabled = false) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const query = useFuelStations(enabled);
  const stations = query.data?.stations;
  const points = useMemo(() => enabled && stations ? stations.map(fuelMapPoint) : empty, [enabled, stations]);
  return {
    layer: 'fuel' as const, label: TRANSIT_POINT_LAYERS.fuel.label, enabled, points,
    status: stations ? 'ready' : query.isError ? 'error' : 'loading',
    toggle: () => setEnabled(value => !value),
    retry: () => { void query.refetch(); },
  };
}
