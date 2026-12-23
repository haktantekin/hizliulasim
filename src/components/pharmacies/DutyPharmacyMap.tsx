'use client';

import { useMemo } from 'react';
import DirectoryMap from '@/components/maps/DirectoryMap';
import type { Coordinate } from '@/lib/transit/contracts';
import { dutyScheduleLabel, type DutyPharmacy } from '@/lib/transit/duty-pharmacies';

type Props = {
  pharmacies: readonly (DutyPharmacy & { latitude: number; longitude: number })[];
  position: Coordinate | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
};

export default function DutyPharmacyMap({ pharmacies, position, selectedId, onSelect }: Props) {
  const points = useMemo(() => pharmacies.map(pharmacy => ({
    ...pharmacy, hours: dutyScheduleLabel(pharmacy),
  })), [pharmacies]);
  return <DirectoryMap category="pharmacy" points={points} position={position}
    selected={points.find(point => point.id === selectedId)} onSelect={onSelect} />;
}
