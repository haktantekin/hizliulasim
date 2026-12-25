'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Car, Footprints, LocateFixed } from 'lucide-react';
import type { Coordinate } from '@/lib/transit/contracts';
import type { RoadMode, RoadPath } from '@/lib/maps/road';
import { buildWalkingEndpointMapModel, type TransitMapModel } from '@/lib/transit/map-model';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { walkingDirectionsLink } from '@/lib/maps/walkingDirections';
import { CookiePreferencesButton, useCookieConsent } from '../ui/CookieBanner';
import { SimpleDirectionsMap } from './DirectionsMap';

interface Props { destination: Coordinate; name: string; mode: RoadMode; accessToken?: string }
const choices = [['walking', 'Yürüyüş', Footprints], ['driving', 'Araç', Car]] as const;

function location([latitude, longitude]: Coordinate, name: string) {
  return {latitude, longitude, name};
}

export default function RoadDirections({destination, name, mode: initialMode, accessToken}: Props) {
  const router = useRouter();
  const allowed = useCookieConsent() === 'accepted';
  const [origin, setOrigin] = useState<Coordinate>();
  const [mode, setMode] = useState(initialMode);
  const [google, setGoogle] = useState(true);
  const fallback = useCallback(() => setGoogle(false), []);
  const [result, setResult] = useState<{key: string; path?: RoadPath}>();
  const [message, setMessage] = useState('');
  const attempt = useRef(0);
  const key = JSON.stringify({origin, destination, mode, google});
  const path = allowed && result?.key === key ? result.path : undefined;
  const choose = useCallback((point: Coordinate) => {
    attempt.current++;
    if (point[0] < 35 || point[0] > 43 || point[1] < 25 || point[1] > 46) {
      setMessage('Türkiye içinde bir başlangıç seçin.');
      return;
    }
    setMessage('');
    setOrigin(point);
  }, []);
  useEffect(() => () => { attempt.current++; }, []);

  function locate() {
    if (!navigator.geolocation) return setMessage('Haritaya dokunarak başlangıcı seçebilirsiniz.');
    const id = ++attempt.current;
    setMessage('Konumunuz alınıyor…');
    requestCurrentPosition(navigator.geolocation, ({coords}) => choose([coords.latitude, coords.longitude]),
      () => setMessage('Konum alınamadı. Haritada başlangıç noktasına dokunun.'),
      {timeout: 9000}, () => attempt.current === id);
  }

  useEffect(() => {
    if (!origin || !allowed || result?.key === key) return;
    const controller = new AbortController();
    const {signal} = controller;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/maps/path', { method: 'POST', cache: 'no-store', signal,
          headers: {'Content-Type':'application/json'}, body: key });
        if (!response.ok) throw new Error();
        const data: RoadPath = await response.json();
        if (signal.aborted) return;
        if (data.provider === 'mapbox' && google) {
          setGoogle(false);
          setResult({key: JSON.stringify({origin, destination, mode, google:false}), path:data});
        } else setResult({key, path:data});
      } catch { if (!signal.aborted) setResult({key}); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key, origin, allowed, google, destination, mode, result?.key]);

  const model = useMemo<TransitMapModel>(() => {
    const target = location(destination, name);
    const map = buildWalkingEndpointMapModel(origin ? location(origin, 'Başlangıç') : target, target);
    if (!origin) map.markers.shift();
    if (mode === 'driving') for (const marker of map.markers) delete marker.points[0].mode;
    if (path) {
      map.segments.push({mode:'walking', coordinates:path.coordinates, color:'#1765ce', dashed:false, dotted:mode === 'walking', highlighted:false});
      if (map.bounds) for (const p of path.coordinates) for (const axis of [0,1]) {
        map.bounds[0][axis] = Math.min(map.bounds[0][axis], p[axis]);
        map.bounds[1][axis] = Math.max(map.bounds[1][axis], p[axis]);
      }
    }
    return map;
  }, [origin, destination, name, path, mode]);
  const external = walkingDirectionsLink(location(destination,name), origin && location(origin,'Başlangıç'));
  const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold';
  return <main data-transit-map-screen className="mx-auto flex h-dvh max-w-5xl flex-col gap-3 overflow-y-auto p-3 pb-24 text-brand-dark-blue">
    <header className="flex items-center gap-3">
      <button type="button" aria-label="Geri" className="grid size-11 shrink-0 place-items-center rounded-full bg-slate-100"
        onClick={() => window.history.length > 1 ? window.history.back() : router.push('/yol-tarifi')}><ArrowLeft size={20}/></button>
      <div><p className="text-xs text-slate-500">Yol Tarifi</p><h1 className="line-clamp-2 text-lg font-bold">{name}</h1></div>
    </header>
    <div className="flex flex-wrap items-center gap-2">
      {choices.map(([value,label,Icon]) => <button key={value} type="button" aria-pressed={value === mode} onClick={() => setMode(value)}
        className={button + ' bg-slate-100 aria-pressed:bg-brand-dark-blue aria-pressed:text-white'}><Icon size={16}/>{label}</button>)}
      {allowed && <button type="button" onClick={locate} className={button + ' bg-brand-soft-blue text-white'}><LocateFixed size={16}/>Konumum</button>}
    </div>
    {allowed ? <>
      <p role="status" className="text-sm">{message || (!origin ? 'Konumunuzu kullanın veya haritada başlangıç noktasına dokunun.'
        : path ? Math.max(1, Math.round(path.seconds/60)) + ' dk · ' + (path.meters / 1000).toLocaleString('tr-TR', {maximumFractionDigits:2}) + ' km'
        : result?.key === key ? 'Rota bulunamadı. Başka bir başlangıç seçin.' : 'Rota hesaplanıyor…')}</p>
      <div className="min-h-48 flex-1">
        <SimpleDirectionsMap model={model} accessToken={accessToken} google={google} googleGeometry={path?.provider === 'google'}
          onGoogleUnavailable={fallback} onPickOrigin={choose} />
      </div>
      {path?.provider === 'google' && <p className="text-xs">{[path.copyright,...path.warnings].join(' ')}</p>}
    </> : <CookiePreferencesButton className={button + ' bg-brand-dark-blue text-white'}>Harita tercihlerini aç</CookiePreferencesButton>}
    <a {...external} href={external.href.replace('travelmode=walking','travelmode='+mode)} className="text-sm underline">Google Maps’te aç</a>
  </main>;
}
