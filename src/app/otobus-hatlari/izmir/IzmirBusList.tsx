'use client';

import Link from 'next/link';
import { useState } from 'react';
import { izmirBusLinePath, type EshotBusLine } from '@/lib/eshotBus';

const PAGE_SIZE = 30;

function normalizeSearch(value: string) {
  return value.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim();
}

export default function IzmirBusList({ lines }: { lines: EshotBusLine[] }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  const matches = terms.length > 0 ? lines.filter(({ code, name, origin, destination }) => {
    const label = normalizeSearch([code, name, origin, destination].join(' '));
    return terms.every((term) => label.includes(term));
  }) : lines;

  return (
    <div>
      <label htmlFor="izmir-bus-search" className="sr-only">İzmir otobüs hatlarında ara</label>
      <input
        id="izmir-bus-search"
        type="search"
        value={query}
        onChange={(event) => { setQuery(event.target.value); setLimit(PAGE_SIZE); }}
        placeholder="Hat numarası veya güzergâh ara"
        className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-gray-900 focus:border-brand-soft-blue focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/20 sm:max-w-lg"
      />
      <p role="status" className="my-3 text-sm text-gray-600">
        {matches.length ? `${matches.length} hat` : 'Aramanızla eşleşen otobüs hattı bulunamadı.'}
      </p>
      <ul className="grid gap-2 md:grid-cols-2">
        {matches.slice(0, limit).map(({ code, name }) => (
          <li key={code}>
            <Link href={izmirBusLinePath(code)} prefetch={false} className="flex h-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 hover:border-brand-soft-blue">
              <span className="shrink-0 rounded-lg bg-brand-soft-blue/10 px-2 py-1 text-sm font-bold text-brand-dark-blue">{code}</span>
              <span className="min-w-0 break-words text-sm font-medium text-gray-900">{name}</span>
            </Link>
          </li>
        ))}
      </ul>
      {matches.length > limit && (
        <button type="button" onClick={() => setLimit((count) => count + PAGE_SIZE)} className="mt-4 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-brand-dark-blue hover:bg-blue-50">
          Daha fazla hat göster
        </button>
      )}
    </div>
  );
}
