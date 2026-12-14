'use client';

import { useMemo } from 'react';
import CityBusLeafletMap from '@/components/bus/CityBusLeafletMap';
import type { AdanaBusDirection } from '@/lib/adanaBus';

const CENTER: [number, number] = [37.0, 35.32];

export default function AdanaBusMap({ direction, alternate }: {
  direction: AdanaBusDirection;
  alternate: boolean;
}) {
  const paths = useMemo(() => [direction.shape], [direction.shape]);

  return <CityBusLeafletMap
    label="Adana güzergâh haritası"
    center={CENTER}
    paths={paths}
    stops={direction.stops}
    color={alternate ? '#087b71' : '#304269'}
  />;
}
