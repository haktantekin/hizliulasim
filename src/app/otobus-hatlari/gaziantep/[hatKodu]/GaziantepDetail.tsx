'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { BusRouteStopCard, BusRouteTabBar, BusRouteTimeGrid } from '@/components/bus/BusRouteDetailParts';
import { buildBusRouteTabs, type BusRouteTabId } from '@/components/bus/bus-route-tabs';
import { useServiceClock } from '@/components/bus/PlannedDepartures';
import { gaziantepCheck, type GaziantepDirection } from '@/lib/gaziantep';
import { formatDeparture } from '../../izmir/[hatKodu]/izmirSchedule';

const RouteMap = dynamic(() => import('@/components/bus/CityBusLeafletMap'), { ssr: false });
const center: [number, number] = [37.06, 37.38];
const control =
  'mt-1 block w-full min-h-11 rounded-lg border border-gray-200 bg-white px-3 text-base font-normal sm:text-sm';

export default function GaziantepDetail({
  code,
  directions,
  bus,
  city = 'Gaziantep',
}: {
  code: string;
  directions: GaziantepDirection[];
  bus: boolean;
  city?: string;
}) {
  const [dir, setDir] = useState(() =>
    directions[0].stops.length < 2 && directions[1]?.stops.length > 1 ? 1 : 0,
  );
  const [day, setDay] = useState<number | null>(null);
  const clock = useServiceClock();
  const slot = day ?? (clock?.day === 'I' ? 1 : clock?.day === 'P' ? 2 : 0);
  const [tab, setTab] = useState<BusRouteTabId>(() =>
    directions.some((d) => d.week.some((day) => day.length)) ? 'schedule' : 'route',
  );
  const { stops, week, shape } = directions[dir];
  const times = [...new Set(week[slot])].map(formatDeparture);
  const tabs = buildBusRouteTabs({
    lineCode: code,
    stopCount: stops.length,
    hasWpContent: false,
    hasNearestStop: false,
    hasLive: false,
  });
  return (
    <div className="space-y-4">
      <BusRouteTabBar tabs={tabs} activeTab={tab} onChange={setTab} stopCount={stops.length} />
      <div className="grid gap-3 text-sm font-semibold sm:grid-cols-2">
        <label className="min-w-0">
          Güzergâh yönü
          <select className={control} value={dir} onChange={(e) => setDir(Number(e.target.value))}>
            {directions.map((v, i) => (
              <option key={i} value={i}>
                {directions.length > 2 ? i + 1 + '. yön' : i ? 'Dönüş' : 'Gidiş'} · {v.stops[0].name} →{' '}
                {v.stops.at(-1)?.name}
              </option>
            ))}
          </select>
        </label>
        {tab === 'schedule' && (
          <label>
            Tarife
            <select className={control} value={slot} onChange={(e) => setDay(Number(e.target.value))}>
              {['Hafta içi', 'Cumartesi', 'Pazar'].map((v, i) => (
                <option value={i} key={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {tab === 'schedule' ? (
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="mb-3 font-semibold">{stops[0].name} kalkış saatleri</h2>
          {times.length ? (
            <BusRouteTimeGrid times={times} />
          ) : (
            <p>Bu tarife için kalkış bilgisi bulunamadı.</p>
          )}
        </section>
      ) : (
        <section>
          <h2 className="mb-3 font-semibold">Güzergâh ve duraklar · {stops.length}</h2>
          <RouteMap
            label={city + ' güzergâh haritası'}
            center={center}
            paths={[shape]}
            stops={stops}
            color="#304269"
          />
          <ol className="mt-3">
            {stops.map((s, i) => (
              <li key={i}>
                <BusRouteStopCard
                  name={s.name}
                  code={s.code}
                  order={s.order}
                  first={i === 0}
                  last={i === stops.length - 1}
                  selected={false}
                  passed={false}
                />
                {bus && city === 'Gaziantep' && (
                  <a
                    className="ml-9 inline-block pb-3 text-xs text-brand-dark-blue underline"
                    target="_blank"
                    rel="noopener noreferrer"
                    href={gaziantepCheck + '?buses=' + s.code}
                  >
                    Belediyede {s.code} durağını sorgula
                  </a>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
