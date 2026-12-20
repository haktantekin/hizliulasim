'use client';

import dynamic from 'next/dynamic';
import { ExternalLink, MapPin } from 'lucide-react';
import { BusRouteStopCard } from '@/components/bus/BusRouteDetailParts';
import { ESKISEHIR_MAP_URL, type EskisehirMapRoute } from '@/lib/eskisehirBus';

const RouteMap = dynamic(() => import('./EskisehirRouteLeaflet'), {
  ssr: false,
  loading: () => (
    <div role="status" className="flex h-[300px] animate-pulse items-center justify-center rounded-xl bg-gray-100 md:h-[400px]">
      <MapPin className="h-8 w-8 text-gray-300" aria-hidden="true" />
      <span className="sr-only">Harita hazırlanıyor…</span>
    </div>
  ),
});

export default function EskisehirRouteMap({ route }: { route: EskisehirMapRoute }) {
  return (
    <>
      <RouteMap route={route} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500">
        <p role="status">{route.stops.length} durak</p>
        <a href={`${ESKISEHIR_MAP_URL}/route/${route.id}`} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-medium text-brand-soft-blue hover:underline">
          Belediye haritasında aç
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
        </a>
      </div>
      <ol aria-label="Sıralı otobüs durakları">
        {route.stops.map(({ id, name, code }, index) => (
          <li key={`${id}-${index}`}>
            <BusRouteStopCard name={name} code={code} order={index + 1} first={index === 0}
              last={index === route.stops.length - 1} selected={false} passed={false} />
          </li>
        ))}
      </ol>
    </>
  );
}
