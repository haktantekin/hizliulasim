'use client';

import { useMemo, useState } from 'react';
import TransitMap from '@/components/maps/TransitMap';
import type { CardPoint } from '@/lib/gaziantepCard';

function search(s: string) {
  return s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');
}
export default function CardFinder({ points }: { points: CardPoint[] }) {
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState<CardPoint>();
  const visible = useMemo(() => {
    const terms = search(query.trim()).split(/\s+/);
    return points.filter((p) => terms.every((term) => search(p.name + ' ' + p.detail).includes(term)));
  }, [points, query]);
  return (
    <>
      <label className="block text-sm font-medium">
        İlçe, mahalle veya bayi ara
        <input
          className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3 py-3 text-base"
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setFocus(undefined);
          }}
          placeholder="Örneğin Şahinbey"
        />
      </label>
      <p className="my-3 text-sm text-gray-600" role="status">
        {visible.length} dolum noktası
      </p>
      {!!visible.length && (
        <div className="grid gap-3 lg:grid-cols-[1fr_2fr]">
          <div className="lg:order-2">
            <TransitMap label="Gaziantep Kart dolum haritası" points={visible} focus={focus} />
          </div>
          <ul className="max-h-72 overflow-y-auto rounded-xl border border-gray-200 bg-white divide-y divide-gray-100 lg:max-h-96">
            {visible.map((p) => (
              <li key={p.lat + ',' + p.lng}>
                <button
                  aria-pressed={focus === p}
                  onClick={() => setFocus(focus === p ? undefined : p)}
                  className="w-full p-3 text-left text-sm hover:bg-slate-50 aria-pressed:bg-blue-50"
                >
                  <strong className="block text-brand-dark-blue">{p.name}</strong>
                  <span className="text-xs text-gray-600">{p.detail}</span>
                </button>
                {focus === p && (
                  <a
                    className="inline-block px-3 py-2 text-sm font-semibold text-brand-dark-blue underline"
                    href={'https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lng}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Yol tarifi al
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
