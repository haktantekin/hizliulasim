"use client";

import { useEffect, useRef, useState } from 'react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import AutocompleteInput from './AutocompleteInput';
import TravelModeSelector from './TravelModeSelector';
import { ArrowRight, LocateFixed } from 'lucide-react';

type Mode = "driving" | "walking" | "bicycling" | "transit";

export default function DirectionsForm({ onNavigate, initialDestination = '' }: { onNavigate?: (url: string) => void; initialDestination?: string }) {
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState(initialDestination);
  const [mode, setMode] = useState<Mode>('driving');

  const [location, setLocation] = useState('');
  const [status, setStatus] = useState('');
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  function editOrigin(text: string) {
    request.current++;
    setStatus('');
    setLocation('');
    setOrigin(text);
  }

  function locate() {
    const error = () => setStatus('Konum alınamadı. Başlangıç noktanızı yazın.');
    if (!navigator.geolocation) return error();
    const id = ++request.current;
    setStatus('Konumunuz alınıyor…');
    requestCurrentPosition(navigator.geolocation, ({coords}) => {
      setLocation([coords.latitude, coords.longitude].join(','));
      setOrigin('');
      setStatus('');
    }, error, {timeout: 9000}, () => request.current === id);
  }

  const openDirections = () => {
    const start = location || origin.trim();
    const end = destination.trim();
    if (!start || !end) return;
    if (onNavigate) {
      const dirflg = { driving: 'd', walking: 'w', bicycling: 'b', transit: 'r' }[mode];
      const params = new URLSearchParams({ output: 'embed', dirflg, saddr: start, daddr: end });
      onNavigate('https://www.google.com/maps?' + params);
    } else {
      const params = new URLSearchParams({ api: '1', origin: start, destination: end, travelmode: mode });
      window.open('https://www.google.com/maps/dir/?' + params, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {location ? <button type="button" className="w-full rounded-lg border border-brand-light-blue px-3 py-2 text-left"
            onClick={() => editOrigin('')}>Konumum · Değiştir</button>
            : <AutocompleteInput placeholder="Nereden?" value={origin} onChange={editOrigin} onSelect={editOrigin} />}
        </div>
        <button type="button" className="flex min-h-11 items-center gap-1 px-2 text-sm text-brand-dark-blue" onClick={locate}>
          <LocateFixed size={17}/> Konumum
        </button>
      </div>
      {status && <p role="status" className="text-sm">{status}</p>}
      <AutocompleteInput placeholder="Nereye gitmek istiyorsun?" value={destination} onChange={setDestination} onSelect={setDestination} />
      {!origin && !location && destination && (
        <div className="text-xs text-gray-500">Rotayı görmek için başlangıç noktanızı yazın veya Konumum’u seçin.</div>
      )}
      <div className="flex items-center justify-between gap-3">
        <TravelModeSelector mode={mode} onChange={setMode} />
        <button
          disabled={!(location || origin.trim()) || !destination.trim()}
          onClick={openDirections}
          title="Rota Oluştur"
          aria-label="Rota Oluştur"
          className="p-2 rounded-lg bg-brand-dark-blue text-white hover:opacity-90 disabled:opacity-40"
        >
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
