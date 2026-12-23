'use client';

import type { ComponentProps } from 'react';
import type { FuelStation } from '@/lib/fuelStations';
import DirectoryMap from '../maps/DirectoryMap';

type Props = Omit<ComponentProps<typeof DirectoryMap>, 'points' | 'category'> & { stations: FuelStation[] };

export default function FuelStationMap({ stations, ...props }: Props) {
  return <DirectoryMap category="fuel" points={stations} {...props} />;
}
