'use client';

import { useMemo } from 'react';
import CityBusLeafletMap from '@/components/bus/CityBusLeafletMap';
import type { EshotDirection } from '@/lib/eshotBus';

const CENTER: [number, number] = [37.87, 32.48];

export default function KonyaBusMap({ direction }: { direction: EshotDirection }) {
  const paths = useMemo(() => [direction.shape], [direction.shape]);

  return <CityBusLeafletMap
    label="Konya güzergâh haritası"
    center={CENTER}
    paths={paths}
    stops={direction.stops}
    color={direction.id.startsWith('1-') ? '#087b71' : '#304269'}
  />;
}
