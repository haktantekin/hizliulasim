'use client';

import { Bus, Clock, Info, Route } from 'lucide-react';
import { useState } from 'react';
import { BusRouteInfoCards, BusRouteStopCard, BusRouteTabBar } from '@/components/bus/BusRouteDetailParts';
import { buildBusRouteTabs, type BusRouteTabId } from '@/components/bus/bus-route-tabs';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { eskisehirLineLabel, type EskisehirBusDetail } from '@/lib/eskisehirBus';
import type { EskisehirPilotRoute } from '@/lib/eskisehirPilotMap';
import { scheduleDataLabel } from '@/lib/iett-static/presentation';
import EskisehirBusSchedule from './EskisehirBusSchedule';
import EskisehirPilotMap from './EskisehirPilotMap';

const directionLabels = { outbound: 'Gidiş', return: 'Dönüş' };

export default function EskisehirBusDetailClient({ line, pilotRoutes }: {
  line: EskisehirBusDetail;
  pilotRoutes: readonly EskisehirPilotRoute[];
}) {
  const [tab, setTab] = useState<BusRouteTabId>('schedule');
  const [routeId, setRouteId] = useState(pilotRoutes[0]?.id ?? line.directions[0]?.id);
  const pilot = pilotRoutes.find(route => route.id === routeId);
  const direction = line.directions.find(item => item.id === (pilot?.direction ?? routeId));
  const label = eskisehirLineLabel(line);
  const headings = buildCityBusDetailHeadings('Eskişehir', label);
  const tabs = buildBusRouteTabs({
    lineCode: label, stopCount: pilot?.stops.length ?? 0, hasWpContent: false, hasLive: false, hasNearestStop: false,
  });
  const routeOptions = pilotRoutes.length
    ? pilotRoutes.map(route => ({ id: route.id, direction: route.direction, name: route.destination, stopCount: route.stops.length }))
    : line.directions.map(item => ({ id: item.id, direction: item.id, name: item.name }));
  const hasVariants = new Set(pilotRoutes.map(route => route.variant)).size > 1;

  function openRoute(id: string) {
    setRouteId(id);
    setTab('route');
  }

  return (
    <div className="space-y-6">
      <BusRouteInfoCards items={[
        { label: 'Hat Kodu', value: label, icon: Bus },
        { label: 'Güzergâh Yönü', value: line.directions.length, icon: Route },
        { label: 'Tarife', value: scheduleDataLabel, icon: Clock },
        { label: 'Veri Kaynağı', value: 'Eskişehir Büyükşehir Belediyesi', icon: Info, compact: true },
      ]} />
      <BusRouteTabBar tabs={tabs} activeTab={tab} stopCount={pilot?.stops.length ?? 0} onChange={setTab} />

      <section hidden={tab !== 'schedule'} aria-labelledby="eskisehir-schedule" className="space-y-4">
        <h2 id="eskisehir-schedule" className="text-lg font-semibold text-gray-900">{headings.schedule}</h2>
        <EskisehirBusSchedule line={line} pilotRoutes={pilotRoutes} onOpenRoute={openRoute} />
      </section>

      <section hidden={tab !== 'route'} aria-labelledby="eskisehir-route" className="space-y-4">
        <h2 id="eskisehir-route" className="text-lg font-semibold text-gray-900">{headings.route}</h2>
        {hasVariants ? (
          <label className="block space-y-1.5 text-sm font-medium text-gray-800">
            <span>Güzergâh ve yön</span>
            <select className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-brand-soft-blue"
              value={routeId} onChange={event => setRouteId(event.target.value)}>
              {pilotRoutes.map(route => (
                <option key={route.id} value={route.id}>
                  {route.variant} · {directionLabels[route.direction]} · {route.origin} → {route.destination}
                </option>
              ))}
            </select>
          </label>
        ) : routeOptions.length > 1 && (
          <div role="group" aria-label="Güzergâh yönü" className="flex flex-wrap gap-2">
            {routeOptions.map(option => (
              <button key={option.id} type="button" aria-pressed={routeId === option.id}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  routeId === option.id ? 'bg-brand-soft-blue text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`} onClick={() => setRouteId(option.id)}>
                {directionLabels[option.direction]} · {option.name}
                {'stopCount' in option && ` (${option.stopCount} durak)`}
              </button>
            ))}
          </div>
        )}

        {pilot && tab === 'route' && <EskisehirPilotMap route={pilot} />}
        {pilot?.variant === 'Karacaşehir' && (
          <p className="text-sm text-gray-600">
            Yolcu haritasında ana güzergâhın son durağı Karacaşehir. Belediye tarifesinin güzergâh metninde Askerî Birlik de yer alıyor.
          </p>
        )}

        {direction?.route.length ? (
          <details open={!pilot} className="rounded-xl border border-gray-200 bg-white p-4">
            <summary className="cursor-pointer text-sm font-medium text-brand-dark-blue">
              Belediye tarifesindeki {hasVariants && 'ana '}güzergâh
            </summary>
            <ol className="mt-3" aria-label="Belediye tarifesindeki güzergâh sırası">
              {direction.route.map((name, index) => (
                <li key={`${index}-${name}`}>
                  <BusRouteStopCard name={name} order={index + 1} first={index === 0}
                    last={index === direction.route.length - 1} selected={false} passed={false} />
                </li>
              ))}
            </ol>
          </details>
        ) : !pilot && <p className="text-sm text-gray-600">Bu yön için güzergâh bilgisi yayımlanmamış.</p>}
      </section>
    </div>
  );
}
