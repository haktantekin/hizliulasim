'use client';

import { useMemo, useState } from 'react';
import { directoryTransitPoints, type DirectoryKind } from '@/lib/operatorDirectory';
import { useOperatorDirectory, useAtms, useHealthCenters, useWorkplaceDirectory } from '@/components/maps/useDirectories';
import { venueMapPoints, type Feature, type VenueCity, type View } from '@/lib/workplaces';
import { atmTransitPoints } from '@/lib/atms';
import { clinicTransitPoints } from '@/lib/healthCenters';
import { TRANSIT_POINT_LAYERS, type TransitExplorePoint } from './transit-explore-map';

const empty: TransitExplorePoint[] = [];
export type DirectoryLayer = 'atms' | 'clinics' | DirectoryKind | View;

function useVenueLayers(initial?: DirectoryLayer, initialCity: VenueCity = 'istanbul') {
  const [city, setCity] = useState(initialCity);
  const [cafes, setCafes] = useState(initial === 'cafes');
  const [work, setWork] = useState(initial === 'work');
  const [features, setFeatures] = useState<Feature[]>([]);
  const query = useWorkplaceDirectory(city, cafes || work);
  const status = query.data ? 'ready' : query.isError ? 'error' : 'loading';
  const retry = () => { void query.refetch(); };
  const points = useMemo(() => venueMapPoints((cafes || work) && query.data ? query.data.items : [], cafes, work, features, city),
    [query.data, cafes, work, features, city]);
  const available = useMemo(() =>
    (['wifi', 'power', 'laptop'] as const).filter(key => features.includes(key) || query.data?.items.some(p => p[key] === 'yes')),
    [query.data, features]);
  function layerState(layer: View, enabled: boolean, toggle: () => void) {
    return { layer, label: TRANSIT_POINT_LAYERS[layer].label, enabled, points: points[layer], toggle, status, retry };
  }
  return {
    cafes: layerState('cafes', cafes, () => { if (!work) setFeatures([]); setCafes(v => !v); }),
    work: layerState('work', work, () => { if (!cafes) setFeatures([]); setWork(v => !v); }),
    venueFilters: {
      available,
      city,
      changeCity: (next: VenueCity) => {
        if (city !== next) {
          setCity(next);
          setFeatures([]);
        }
      },
      features,
      failed: status === 'error',
      backupDate: query.data?.source === 'backup'
        ? new Date(query.data.updatedAt).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' })
        : null,
      retry,
      count: query.data ? points.cafes.length + points.work.length : null,
      toggle: (key: Feature) => setFeatures(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]),
    },
  };
}

export function useDirectoryLayers(initial?: DirectoryLayer, initialCity?: VenueCity) {
  const venues = useVenueLayers(initial, initialCity);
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
    ...venues, cargo, wifi, bread, taxi, market, library,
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
