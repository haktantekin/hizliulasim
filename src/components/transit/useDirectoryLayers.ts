'use client';

import { useMemo, useState } from 'react';
import { cargoTransitPoints } from '@/lib/cargo';
import { useCargo, useAtms, useHealthCenters } from '@/components/maps/useDirectories';
import { atmTransitPoints } from '@/lib/atms';
import { clinicTransitPoints } from '@/lib/healthCenters';
import { TRANSIT_POINT_LAYERS, type TransitExplorePoint } from './transit-explore-map';

const empty: TransitExplorePoint[] = [];
export type DirectoryLayer = 'atms' | 'clinics' | 'cargo';

export function useDirectoryLayers(initial?: DirectoryLayer) {
  const [showCargo, setCargo] = useState(initial === 'cargo');
  const [showAtms, setAtms] = useState(initial === 'atms');
  const [showClinics, setClinics] = useState(initial === 'clinics');
  const cargoQuery = useCargo(showCargo);
  const atmQuery = useAtms(showAtms);
  const clinicQuery = useHealthCenters(showClinics);
  const cargoPoints = useMemo(() => showCargo && cargoQuery.data ? cargoTransitPoints(cargoQuery.data.items) : empty,
    [showCargo, cargoQuery.data]);
  const atmPoints = useMemo(() => showAtms && atmQuery.data ? atmTransitPoints(atmQuery.data.items) : empty,
    [showAtms, atmQuery.data]);
  const clinicPoints = useMemo(() => showClinics && clinicQuery.data ? clinicTransitPoints(clinicQuery.data) : empty,
    [showClinics, clinicQuery.data]);
  return {
    cargo: {
      layer: 'cargo' as const, label: TRANSIT_POINT_LAYERS.cargo.label, enabled: showCargo, points: cargoPoints,
      status: cargoQuery.data ? 'ready' : cargoQuery.isError ? 'error' : 'loading',
      toggle: () => setCargo(v => !v), retry: () => { void cargoQuery.refetch(); },
    },
    atms: {
      layer: 'atms' as const, label: TRANSIT_POINT_LAYERS.atms.label, enabled: showAtms, points: atmPoints,
      status: atmQuery.data ? 'ready' : atmQuery.isError ? 'error' : 'loading',
      toggle: () => setAtms(v => !v), retry: () => { void atmQuery.refetch(); },
    },
    clinics: {
      layer: 'clinics' as const, label: TRANSIT_POINT_LAYERS.clinics.label, enabled: showClinics, points: clinicPoints,
      status: clinicQuery.data ? 'ready' : clinicQuery.isError ? 'error' : 'loading',
      toggle: () => setClinics(v => !v), retry: () => { void clinicQuery.refetch(); },
    },
  };
}
