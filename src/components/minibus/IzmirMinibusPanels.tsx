'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { MapPin } from 'lucide-react';
import type { IzmirMinibusDetail, IzmirMinibusRoute } from '@/lib/izmirMinibusDetails';
import MinibusRouteMap from './MinibusRouteMap';

export type IzmirProps = { lineName: string; izmir: IzmirMinibusDetail };

function variantLabel(routes: IzmirMinibusRoute[], index: number) {
  const { title, direction } = routes[index];
  const same = routes.filter(r => r.title === title && r.direction === direction);
  const suffix = same.length > 1 ? ' · ' + (same.indexOf(routes[index]) + 1) : '';
  return (direction ? direction + ' · ' : '') + title + suffix;
}

function IzmirFares({ fares }: Pick<IzmirMinibusDetail, 'fares'>) {
  if (!fares.length) {
    return (
      <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Belediye bu hat için ücret tarifesi yayımlamamış. Binmeden önce ücreti araçta teyit edin.
      </p>
    );
  }
  const prices = new Map<string, Set<number>>();
  for (const { label, amount } of fares) {
    if (!prices.has(label)) prices.set(label, new Set());
    prices.get(label)!.add(amount);
  }
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-gray-50 text-gray-700">
          <tr><th scope="col" className="p-4">Güzergâh</th><th scope="col" className="p-4 text-right">Ücret</th></tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {[...prices].map(([label, amounts]) => (
            <tr key={label}>
              <th scope="row" className="break-words p-4 font-normal">{label}</th>
              <td className="p-4 text-right font-semibold text-brand-soft-blue">
                {amounts.size === 1 ? (
                  <span className="whitespace-nowrap">{[...amounts][0].toLocaleString('tr-TR')} TL</span>
                ) : (
                  <span className="text-xs text-amber-800">Tarifede farklı tutarlar var. Araçta teyit edin.</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function IzmirMinibusPanels({ lineName, izmir, activeTab }: IzmirProps & { activeTab: string }) {
  const { routes, shapes, fares, districts } = izmir;
  const [selected, setSelected] = useState(0);
  const route = routes[selected];
  const shape = route && shapes[route.shape];
  const sections = useMemo(() => {
    if (!shape) return [];
    const coords: [number, number][] = JSON.parse(shape);
    return [coords.map(([lat, lng]) => ({ lat, lng }))];
  }, [shape]);
  const paired = routes.length === 2 && routes[0].direction === 'Gidiş' && routes[1].direction === 'Dönüş';

  if (activeTab === 'fare') {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-gray-900">{lineName} Minibüs Ücret Tarifesi</h2>
        <IzmirFares fares={fares} />
        {!route && <p className="text-sm text-gray-600">Belediye bu hat için güzergâh haritası paylaşmamış.</p>}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-gray-900">
        {lineName} {activeTab === 'route' ? 'Minibüs Güzergâhı' : 'Hat Bilgileri'}
      </h2>
      <ul aria-label="İlgili ilçeler" className="flex flex-wrap gap-2">
        {districts.map(({ name, slug }) => (
          <li key={slug}>
            <Link href={`/minibus-hatlari/izmir/${slug}`} className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-2 text-sm font-medium text-brand-soft-blue hover:underline">
              <MapPin className="size-4" aria-hidden="true" />{name}
            </Link>
          </li>
        ))}
      </ul>
      {!route ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Belediye bu hat için güzergâh haritası paylaşmamış. Ücret Tarifesi sekmesinden yolculuk ücretlerini inceleyebilirsiniz.
        </p>
      ) : (
        <>
          {paired ? (
            <div role="group" aria-label="Güzergâh yönü" className="flex flex-wrap gap-2">
              {routes.map((item, index) => (
                <button type="button" key={item.direction} aria-pressed={selected === index}
                  onClick={() => setSelected(index)}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${selected === index ? 'bg-brand-soft-blue text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                  {item.direction}
                </button>
              ))}
            </div>
          ) : routes.length > 1 && (
            <label className="block text-sm font-medium text-gray-700">
              Güzergâh ve yön
              <select className="mt-2 block min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm"
                value={selected} onChange={event => setSelected(Number(event.target.value))}>
                {routes.map((_, i) => <option key={i} value={i}>{variantLabel(routes, i)}</option>)}
              </select>
            </label>
          )}
          <p aria-live="polite" className="text-sm font-semibold text-gray-800">{variantLabel(routes, selected)}</p>
          {activeTab === 'route' ? (
            <>
              <MinibusRouteMap sections={sections} color={route.direction === 'Dönüş' ? '#e87924' : '#304269'} />
              {routes.some((other, index) => index !== selected && other.shape === route.shape) && (
                <p className="text-xs text-gray-600">Belediye bu güzergâhın birden fazla kaydı için aynı harita çizgisini kullanıyor.</p>
              )}
            </>
          ) : (
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <h3 className="mb-2 font-semibold text-gray-900">Belediyenin güzergâh açıklaması</h3>
              <p className="whitespace-pre-line break-words text-sm leading-7 text-gray-700">
                {route.description || 'Bu güzergâh için açıklama yayımlanmamış.'}
              </p>
              {route.description && (
                <p className="mt-3 text-xs text-gray-600">Açıklamada geçen cadde ve sokakların her birinde yolcu alınıp indirilmesi mümkün olmayabilir.</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
