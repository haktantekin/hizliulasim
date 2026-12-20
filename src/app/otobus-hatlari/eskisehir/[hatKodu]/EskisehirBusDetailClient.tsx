'use client';

import { Bus, Clock, Info, Route } from 'lucide-react';
import { useState } from 'react';
import { BusRouteInfoCards, BusRouteStopCard, BusRouteTabBar } from '@/components/bus/BusRouteDetailParts';
import { buildBusRouteTabs, type BusRouteTabId } from '@/components/bus/bus-route-tabs';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { eskisehirLineLabel, type EskisehirBusDetail, type EskisehirMapRoute } from '@/lib/eskisehirBus';
import { scheduleDataLabel } from '@/lib/iett-static/presentation';
import EskisehirBusSchedule from './EskisehirBusSchedule';
import EskisehirRouteMap from './EskisehirRouteMap';

const directionLabels = { outbound: 'Gidiş', return: 'Dönüş' };

export default function EskisehirBusDetailClient({ line, routes }: {
  line: EskisehirBusDetail;
  routes: readonly EskisehirMapRoute[];
}) {
  const [tab, setTab] = useState<BusRouteTabId>('schedule');
  const [routeId, setRouteId] = useState(routes[0]?.id ?? line.directions[0]?.id);
  const activeRoute = routes.find(route => route.id === routeId);
  const direction = line.directions.find(item => item.id === (activeRoute?.direction ?? routeId));
  const label = eskisehirLineLabel(line);
  const headings = buildCityBusDetailHeadings('Eskişehir', label);
  const tabs = buildBusRouteTabs({
    lineCode: label, stopCount: activeRoute?.stops.length ?? 0, hasWpContent: false, hasLive: false, hasNearestStop: false,
  });
  const routeOptions = line.directions.flatMap(item => {
    const matches = routes.filter(route => route.direction === item.id);
    if (!matches.length) {
      return [{ id: item.id, direction: item.id, name: item.name, stopCount: 0, variant: '', origin: '' }];
    }
    return matches.map(route => ({
      id: route.id, direction: route.direction, name: route.destination, stopCount: route.stops.length,
      variant: route.variant, origin: route.origin,
    }));
  });
  const hasVariants = routeOptions.length > line.directions.length;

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
      <BusRouteTabBar tabs={tabs} activeTab={tab} stopCount={activeRoute?.stops.length ?? 0} onChange={setTab} />

      <section hidden={tab !== 'schedule'} aria-labelledby="eskisehir-schedule" className="space-y-4">
        <h2 id="eskisehir-schedule" className="text-lg font-semibold text-gray-900">{headings.schedule}</h2>
        <EskisehirBusSchedule line={line} routes={routes} onOpenRoute={openRoute} />
      </section>

      <section hidden={tab !== 'route'} aria-labelledby="eskisehir-route" className="space-y-4">
        <h2 id="eskisehir-route" className="text-lg font-semibold text-gray-900">{headings.route}</h2>
        {hasVariants ? (
          <label className="block space-y-1.5 text-sm font-medium text-gray-800">
            <span>Güzergâh ve yön</span>
            <select className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-brand-soft-blue"
              value={routeId} onChange={event => setRouteId(event.target.value)}>
              {routeOptions.map(route => (
                <option key={route.id} value={route.id}>
                  {route.variant && `${route.variant} · `}{directionLabels[route.direction]} · {route.origin && `${route.origin} → `}{route.name}
                  {route.stopCount > 0 && ` (${route.stopCount} durak)`}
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
                {option.stopCount > 0 && ` (${option.stopCount} durak)`}
              </button>
            ))}
          </div>
        )}

        {activeRoute && tab === 'route' && <EskisehirRouteMap route={activeRoute} />}
        {!activeRoute && (
          <p role="status" className="rounded-lg bg-gray-50 px-4 py-3 text-sm text-gray-600">
            Bu yön için doğrulanmış durak konumları ve harita çizimi henüz yok.
          </p>
        )}
        {activeRoute?.variant === 'Karacaşehir' && (
          <p className="text-sm text-gray-600">
            Yolcu haritasında ana güzergâhın son durağı Karacaşehir. Belediye tarifesinin güzergâh metninde Askerî Birlik de yer alıyor.
          </p>
        )}

        {direction?.route.length ? (
          <details open={!activeRoute} className="rounded-xl border border-gray-200 bg-white p-4">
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
        ) : !activeRoute && <p className="text-sm text-gray-600">Bu yön için güzergâh bilgisi yayımlanmamış.</p>}
      </section>
    </div>
  );
}
