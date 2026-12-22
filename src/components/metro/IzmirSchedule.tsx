'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft } from 'lucide-react';
import type { IzmirCatalog } from '@/lib/openTransitCatalogs';
import type { Schedule } from '@/lib/izmirServices';
import { PlannedDepartures, useServiceClock } from '@/components/bus/PlannedDepartures';

const days = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const control =
  'block mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-normal text-slate-900 sm:text-sm';

export default function IzmirSchedule({ train = false, rail }: { train?: boolean; rail: Pick<IzmirCatalog, 'izban' | 'piers'> }) {
  const clock = useServiceClock();
  const today = clock ? new Date(clock.date + 'T12:00Z').getUTCDay() || 7 : 0;
  const [from, setFrom] = useState(() => {
    const ids = train ? rail.izban.map(s => s.IstasyonId) : rail.piers.map(s => s.IskeleId);
    const preferred = train ? 34 : 1;
    return ids.includes(preferred) ? preferred : ids[0];
  });
  const [to, setTo] = useState(() => {
    if (!train) return 0;
    const ids = rail.izban.map(s => s.IstasyonId).filter(id => id !== from);
    return ids.includes(31) ? 31 : ids[0];
  });
  const [port, setPort] = useState('');
  const [car, setCar] = useState(false);
  const target = to || today;
  const url = '/api/izmir/sefer?tur=' + (train ? 'izban' : 'vapur') + '&kalkis=' + from + '&hedef=' + target;
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: ['izmir-schedule', url],
    enabled: !!target,
    retry: false,
    staleTime: 120000,
    refetchInterval: 300000,
    queryFn: async ({ signal }): Promise<Schedule> => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw Error('Tarife alınamadı');
      return response.json();
    },
  });
  const items = data?.rows ?? [];
  const ports = [...new Set(items.flatMap((r) => r.destinations))].sort((a, b) => a.localeCompare(b, 'tr'));
  const rows = items.filter((r) => (!car || r.car) && (!port || r.destinations.includes(port)));
  const times = rows.filter((r) => !r.cancelled).map((r) => r.time);
  const stations = rail.izban.map((s) => (
    <option key={s.IstasyonId} value={s.IstasyonId}>
      {s.IstasyonAdi}
    </option>
  ));
  return (
    <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="font-bold text-brand-dark-blue">
        {train ? 'İZBAN kalkış ve varış saatleri' : 'İskeleden kalkışlar'}
      </h2>
      <div className="grid items-end gap-3 text-sm font-semibold sm:grid-cols-[1fr_auto_1fr]">
        <label className="min-w-0">
          Kalkış
          <select
            className={control}
            value={from}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (train && v === to) setTo(from);
              setFrom(v);
              setPort('');
              setCar(false);
            }}
          >
            {train
              ? stations
              : rail.piers.map((p) => (
                  <option key={p.IskeleId} value={p.IskeleId}>
                    {p.Adi}
                  </option>
                ))}
          </select>
        </label>
        {train ? (
          <button
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-50 px-3 text-brand-dark-blue"
            onClick={() => {
              setTo(from);
              setFrom(to);
            }}
            aria-label="İstasyonları değiştir"
          >
            <ArrowRightLeft size={18} />
            <span className="sm:hidden">Yönü değiştir</span>
          </button>
        ) : (
          <label>
            Gün
            <select
              className={control}
              value={to}
              onChange={(e) => {
                setTo(Number(e.target.value));
                setPort('');
              }}
            >
              <option value={0}>Bugün{today ? ' · ' + days[today - 1] : ''}</option>
              {days.map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="min-w-0">
          Varış
          {train ? (
            <select
              className={control}
              value={to}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v === from) setFrom(to);
                setTo(v);
              }}
            >
              {stations}
            </select>
          ) : (
            <select className={control} value={port} onChange={(e) => setPort(e.target.value)}>
              <option value="">Bütün iskeleler</option>
              {ports.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          )}
        </label>
      </div>
      {!train && (
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={car}
            onChange={(e) => setCar(e.target.checked)}
          />
          Sadece arabalı vapurlar
        </label>
      )}
      <p className="text-sm text-slate-600">
        Planlı saatlerdir. Özel günlerde ve hizmet değişikliklerinde güncel duyuruları kontrol edin.
      </p>
      {isPending ? (
        <p role="status">Saatler yükleniyor…</p>
      ) : isError ? (
        <p role="status">
          Tarife şu anda alınamadı.{' '}
          <button onClick={() => refetch()} className="underline">
            Tekrar dene
          </button>
        </p>
      ) : (
        <>
          {data.saved && (
            <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              Güncel sorgu başarısız. {data.saved} tarihli kayıtlı tarife gösteriliyor. Son değişiklikler
              eksik olabilir.
            </p>
          )}
          {(train || target === today) && !data.saved && (
            <PlannedDepartures times={times} clock={clock} label="Sıradaki planlı kalkışlar" />
          )}
          <p role="status" className="text-sm font-semibold">
            {rows.length ? rows.length + ' sefer kaydı' : 'Bu seçim için sefer bilgisi bulunamadı.'}
          </p>
          <ol className="grid max-h-[28rem] gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((row, i) => (
              <li key={i} className="rounded-lg bg-slate-50 p-3 text-sm">
                <strong className="tabular-nums text-brand-dark-blue">{row.time}</strong> →{' '}
                {row.arrival
                  ? row.arrival + (row.arrival < row.time ? ' (ertesi gün)' : '')
                  : row.destinations.join(' → ')}
                {row.car && <span className="block text-xs font-semibold text-teal-800">Arabalı vapur</span>}
                {row.cancelled && <strong className="block text-red-700">İptal</strong>}
                {row.note && <p className="text-xs text-slate-600">{row.note}</p>}
              </li>
            ))}
          </ol>
        </>
      )}
      <a
        className="inline-block text-sm font-medium text-brand-dark-blue underline"
        target="_blank"
        rel="noopener noreferrer"
        href={train ? 'https://www.izban.com.tr/' : 'https://www.izdeniz.com.tr/'}
      >
        {train ? 'İZBAN' : 'İZDENİZ'} duyurularını kontrol et
      </a>
    </section>
  );
}
