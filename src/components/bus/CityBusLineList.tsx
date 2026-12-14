import Link from 'next/link';
import { useState } from 'react';
import type { EshotBusLine } from '@/lib/eshotBus';

function normalizeSearch(text: string) {
  return text.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim();
}

export default function CityBusLineList({ city, searchId, lines, linePath }: {
  city: string;
  searchId: string;
  lines: readonly EshotBusLine[];
  linePath: (code: string) => string;
}) {
  const [query, setQuery] = useState('');
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  const matches = terms.length ? lines.filter(({ code, name, origin, destination }) => {
    const label = normalizeSearch([code, code.replaceAll('-', ''), name, origin, destination].join(' '));
    return terms.every((term) => label.includes(term));
  }) : lines;

  return (
    <div>
      <label htmlFor={searchId} className="sr-only">{city} otobüs hatlarında ara</label>
      <input
        id={searchId}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Hat numarası veya güzergâh ara"
        className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-gray-900 focus:border-brand-soft-blue focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/20 sm:max-w-lg"
      />
      <p role="status" className="my-3 text-sm text-gray-600">
        {matches.length ? `${matches.length} hat` : 'Aramanızla eşleşen otobüs hattı bulunamadı.'}
      </p>
      <ul className="grid gap-2 md:grid-cols-2">
        {matches.map(({ code, name }) => (
          <li key={code}>
            <Link href={linePath(code)} prefetch={false} className="flex h-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 hover:border-brand-soft-blue">
              <span className="shrink-0 rounded-lg bg-brand-soft-blue/10 px-2 py-1 text-sm font-bold text-brand-dark-blue">{code}</span>
              <span className="min-w-0 break-words text-sm font-medium text-gray-900">{name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
