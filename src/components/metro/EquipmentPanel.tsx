'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { equipmentLabels, groups, type Equipment, type EquipmentReport } from '@/lib/equipment';

export function useEquipment() {
  return useQuery({
    queryKey: ['metro-equipment'],
    queryFn: async ({ signal }): Promise<EquipmentReport> => {
      const res = await fetch('/api/metro/ekipman', { signal });
      if (!res.ok) throw Error('Ekipman verisi alınamadı');
      const report = await res.json();
      if (Date.now() - Date.parse(report.checked) > 600000) throw Error('Eski kayıt');
      return report;
    },
    staleTime: 60000,
    refetchInterval: 120000,
    retry: 1,
  });
}

export function EquipmentNotice({ query }: { query: ReturnType<typeof useEquipment> }) {
  const report = query.data;
  return (
    <div className="my-3 text-xs leading-5 text-slate-600" role="status">
      {query.isPending ? (
        'Ekipman durumu sorgulanıyor…'
      ) : query.isError || !report ? (
        'Ekipman bilgisi şu an alınamadı.'
      ) : (
        <>
          Son kontrol{' '}
          {new Date(report.checked).toLocaleString('tr-TR', {
            timeZone: 'Europe/Istanbul',
            dateStyle: 'short',
            timeStyle: 'short',
          })}
          .{report.unavailable.length > 0 && ' ' + report.unavailable.join(', ') + ' bilgisi eksik.'}
        </>
      )}{' '}
      Uyarılar yalnız ilgili ekipmanı kapsar.{' '}
      <a
        className="underline"
        href="https://www.metro.istanbul/SeferDurumlari/Ariza"
        target="_blank"
        rel="noopener noreferrer"
      >
        Metro İstanbul ayrıntıları
      </a>
    </div>
  );
}

export function EquipmentBadges({ items }: { items: Equipment[] }) {
  if (!items.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {equipmentLabels(items).map((label) => (
        <span key={label} className="rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900">
          {label}
        </span>
      ))}
    </div>
  );
}

export default function EquipmentPanel() {
  const query = useEquipment();
  const [filter, setFilter] = useState('');
  const [group, setGroup] = useState('');
  const stations = new Map<string, Equipment[]>();
  for (const row of query.isError ? [] : (query.data?.items ?? [])) {
    if (group && row.group !== group) continue;
    if (
      !(row.line + ' ' + row.station)
        .toLocaleLowerCase('tr-TR')
        .includes(filter.trim().toLocaleLowerCase('tr-TR'))
    )
      continue;
    const key = row.lineId + ':' + row.stationId;
    stations.set(key, [...(stations.get(key) ?? []), row]);
  }
  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-bold text-brand-dark-blue">İstanbul metro ve tramvay ekipman uyarıları</h2>
      <EquipmentNotice query={query} />
      <div className="mb-3 flex flex-wrap gap-2">
        <input
          type="search"
          aria-label="Hat veya istasyon ara"
          placeholder="Hat veya istasyon ara"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 p-2 text-sm"
        />
        <select
          aria-label="Ekipman türü"
          className="rounded-lg border border-slate-300 p-2 text-sm"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="">Tüm ekipmanlar</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </div>
      <div className="max-h-96 overflow-auto divide-y divide-slate-100">
        {[...stations].map(([key, items]) => (
          <Link
            key={key}
            href={'/rayli-sistemler/' + encodeURIComponent(items[0].line)}
            prefetch={false}
            className="block py-3 text-sm font-semibold text-brand-dark-blue hover:bg-slate-50"
          >
            {items[0].line} · {items[0].station}
            <EquipmentBadges items={items} />
          </Link>
        ))}
        {query.isSuccess && !stations.size && <p className="text-sm">Alınan kayıtlarda eşleşen uyarı yok.</p>}
      </div>
    </section>
  );
}
