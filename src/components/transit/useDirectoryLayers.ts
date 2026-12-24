'use client';

import { useMemo, useState } from 'react';
import { directoryTransitPoints, type DirectoryKind } from '@/lib/operatorDirectory';
import { useOperatorDirectory, useAtms, useHealthCenters } from '@/components/maps/useDirectories';
import { atmTransitPoints } from '@/lib/atms';
import { clinicTransitPoints } from '@/lib/healthCenters';
import { TRANSIT_POINT_LAYERS, type TransitExplorePoint } from './transit-explore-map';

const empty: TransitExplorePoint[] = [];
export type DirectoryLayer = 'atms' | 'clinics' | DirectoryKind;

export function useDirectoryLayers(initial?: DirectoryLayer) {
  const cargo = useOperatorLayer('cargo', initial);
  const wifi = useOperatorLayer('wifi', initial);
  const bread = useOperatorLayer('bread', initial);
  const taxi = useOperatorLayer('taxi', initial);
  const market = useOperatorLayer('market', initial);
  const library = useOperatorLayer('library', initial);
  const [showAtms, setAtms] = useState(initial === 'atms');
  const [showClinics, setClinics] = useState(initial === 'clinics');
  const atmQuery = useAtms(showAtms);
  const clinicQuery = useHealthCenters(showClinics);
  const atmPoints = useMemo(() => showAtms && atmQuery.data ? atmTransitPoints(atmQuery.data.items) : empty,
    [showAtms, atmQuery.data]);
  const clinicPoints = useMemo(() => showClinics && clinicQuery.data ? clinicTransitPoints(clinicQuery.data) : empty,
    [showClinics, clinicQuery.data]);
  return {
    cargo, wifi, bread, taxi, market, library,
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

function useOperatorLayer<K extends DirectoryKind>(layer: K, initial?: DirectoryLayer) {
  const [enabled, setEnabled] = useState(initial === layer);
  const query = useOperatorDirectory(layer, enabled);
  const points = useMemo(() => enabled && query.data ? directoryTransitPoints(query.data.items) : empty,
    [enabled, query.data]);
  return {
    layer, label: TRANSIT_POINT_LAYERS[layer].label, enabled, points,
    status: query.data ? 'ready' : query.isError ? 'error' : 'loading',
    toggle: () => setEnabled(v => !v), retry: () => { void query.refetch(); },
  };
}
