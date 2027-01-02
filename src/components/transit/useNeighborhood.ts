import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { insideIstanbulMap } from '@/app/harita/ortakoy/istanbul';
import { haversineDistanceMeters } from '@/lib/transit/distance';
import type { TransitMapModel } from '@/lib/transit/map-model';
import { slopeIndex, type AccessKind, type Neighborhood } from '@/lib/transit/nearby-access';
import type { TransitMapPosition } from './transit-explore-map';
import { useAccessSnapshot } from './WalkAccessPanel';

const slopesUrl = '/terrain/istanbul-slopes-v1.bin';

export function useNeighborhood(enabled: boolean, kinds: AccessKind[], model: TransitMapModel | null) {
  const active = enabled && !!kinds.length;
  // The filters start enabled. Don't fetch the city-wide datasets while
  // the user is still viewing an overview of a route or the whole city.
  const [streetScale, setStreetScale] = useState(false);
  const hazards = active && streetScale && kinds.some(kind => kind !== 'steep');
  const steep = active && streetScale && kinds.includes('steep');
  const data = useAccessSnapshot(hazards);
  const slopes = useQuery({
    queryKey: ['walk-slopes', slopesUrl],
    queryFn: async ({signal}) => {
      const response = await fetch(slopesUrl, {signal});
      if (!response.ok) throw Error('Slope data unavailable');
      return slopeIndex(await response.arrayBuffer());
    },
    enabled: steep,
    staleTime: Infinity,
    gcTime: 300_000,
    retry: false,
  });
  const [status, setStatus] = useState('');
  const neighborhood = useMemo<Neighborhood | undefined>(() => active ? {
    kinds, features: data.data?.features, slopes: slopes.data,
    protectedPoints: [...(model?.markers ?? []), ...(model?.warnings?.items ?? [])].map(p => p.coordinate),
    status: setStatus, onStreetScale: setStreetScale,
  } : undefined, [active, kinds, data.data, slopes.data, model]);
  const failed = (hazards && data.isError) || (steep && slopes.isError);
  const loading = (hazards && data.isFetching) || (steep && slopes.isFetching);
  return {
    neighborhood,
    message: loading ? 'İşaretler yükleniyor…' : failed ? 'Bazı işaretler yüklenemedi' : model ? '' : status,
    retry: failed && !loading ? () => {
      if (hazards && data.isError) void data.refetch();
      if (steep && slopes.isError) void slopes.refetch();
    } : undefined,
  };
}

// A route owns its own GPS watch. Never restart the free walk automatically
// after clearing a route or returning to the supported area.
export function useFreeWalk(allowed: boolean, focus: (position: TransitMapPosition) => void) {
  const [walk, setWalk] = useState<'off' | 'pending' | 'active'>('off');
  const [error, setError] = useState('');
  const walking = allowed && walk !== 'off';
  if (!allowed && walk !== 'off') setWalk('off');
  function stop() {
    setWalk('off');
    setError('');
  }
  function start() {
    if (!navigator.geolocation) {
      setError('Konum desteklenmiyor. Haritayı kaydırabilirsin.');
      return;
    }
    setError('');
    setWalk('pending');
  }
  useEffect(() => {
    if (!walking) return;
    let watch: number | undefined;
    let generation = 0;
    let previous: GeolocationCoordinates | undefined;
    function clear() {
      generation++;
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      watch = undefined;
    }
    function observe() {
      clear();
      if (document.hidden) return;
      previous = undefined;
      const current = generation;
      function fail(message: string) {
        if (current !== generation) return;
        clear();
        setWalk('off');
        setError(message);
      }
      try {
        watch = navigator.geolocation.watchPosition(({coords}) => {
          if (current !== generation) return;
          const {latitude, longitude, accuracy} = coords;
          if (!insideIstanbulMap(coords)) return fail('Serbest yürüyüş şimdilik İstanbul’da kullanılabilir.');
          setError('');
          setWalk('active');
          if (previous && haversineDistanceMeters([previous.latitude, previous.longitude], [latitude, longitude]) < 8) return;
          const preserveZoom = !!previous;
          previous = coords;
          focus({latitude, longitude, accuracy, zoom: 17, preserveZoom});
        }, err => {
          if (current !== generation) return;
          if (err.code === 1) return fail('Konum izni verilmedi. Haritayı kaydırabilirsin.');
          // A timeout or temporary signal loss does not terminate watchPosition.
          // Keep the last view until the next fix arrives.
          setError('Konum sinyali bekleniyor…');
        },
        {enableHighAccuracy: true, timeout: 20000, maximumAge: 5000});
      } catch {
        fail('Konum takibi başlatılamadı.');
      }
    }
    observe();
    document.addEventListener('visibilitychange', observe);
    return () => {
      document.removeEventListener('visibilitychange', observe);
      clear();
    };
  }, [walking, focus]);
  return { walking, start, stop, message: error || (walk === 'pending' ? 'Konum aranıyor…' : '') };
}
