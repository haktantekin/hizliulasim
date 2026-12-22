'use client';
import { useState } from 'react';
import type { IzmirCatalog } from '@/lib/openTransitCatalogs';
import IzmirSchedule, { control } from './IzmirSchedule';
import { useServiceClock } from '@/components/bus/PlannedDepartures';
import TransitMap from '@/components/maps/TransitMap';

const tabs = ['İZBAN', 'Metro', 'Tramvay'];
const tariffs = ['Hafta içi', 'Cumartesi', 'Pazar'];

export default function IzmirRail({ rail }: { rail: IzmirCatalog }) {
  const [tab, setTab] = useState(0);
  const [tram, setTram] = useState(0);
  const [day, setDay] = useState(0);
  const clock = useServiceClock();
  const tariff = day || (clock?.day === 'P' ? 3 : clock?.day === 'I' ? 2 : 1);
  const line = tab === 2 ? rail.trams[tram] : { stops: rail.metro, service: rail.service };
  const stops =
    tab === 0
      ? rail.izban.map((s) => ({ name: s.IstasyonAdi, lat: Number(s.Enlem), lng: Number(s.Boylam) }))
      : line.stops.map((s) => ({ name: s.Adi, lat: s.Enlem, lng: s.Boylam }));
  const times = line.service.filter((t) => t.TarifeId === tariff);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {tabs.map((label, i) => (
          <button
            key={label}
            aria-pressed={tab === i}
            onClick={() => setTab(i)}
            className={
              'rounded-lg border py-3 text-sm font-semibold ' +
              (tab === i
                ? 'border-brand-dark-blue bg-brand-dark-blue text-white'
                : 'border-gray-200 bg-white text-brand-dark-blue')
            }
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 0 ? (
        <IzmirSchedule train rail={rail} />
      ) : (
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="font-bold text-brand-dark-blue">{tabs[tab]} sefer sıklığı</h2>
          <div className="my-4 grid gap-3 text-sm font-semibold md:grid-cols-2">
            {tab === 2 && (
              <label className="min-w-0">
                Hat ve yön
                <select className={control} value={tram} onChange={(e) => setTram(Number(e.target.value))}>
                  {rail.trams.map((t, i) => (
                    <option key={t.label} value={i}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Tarife
              <select className={control} value={day} onChange={(e) => setDay(Number(e.target.value))}>
                <option value={0}>Bugün · {tariffs[tariff - 1]}</option>
                {tariffs.map((t, i) => (
                  <option key={t} value={i + 1}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {times.length ? (
            <ul className="divide-y divide-gray-100 text-sm">
              {times.map((t) => (
                <li key={t.Sira} className="flex justify-between gap-4 py-2">
                  <span>
                    {t.BaslangicSaati.slice(0, 5)} – {t.BitisSaati.slice(0, 5)}
                  </span>
                  <strong>{String(t.Aralik).replace('.', ',')} dk</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">Seçilen yön için sıklık bilgisi yayımlanmamış.</p>
          )}
        </section>
      )}
      <section>
        <h2 className="mb-3 font-bold text-brand-dark-blue">
          {tabs[tab]} istasyonları · {stops.length}
        </h2>
        <TransitMap label={tabs[tab] + ' istasyon haritası'} points={stops} />
        <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {stops.map((p, i) => (
            <li key={i} className="rounded-lg border border-gray-200 bg-white p-3 text-sm">
              <span className="mr-3 text-slate-500">{i + 1}</span>
              {p.name}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
