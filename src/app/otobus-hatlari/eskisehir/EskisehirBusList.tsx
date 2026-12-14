'use client';

import Link from 'next/link';
import { useState } from 'react';
import { eskisehirBusLinePath, eskisehirLineBadgeClass, eskisehirLineLabel, type EskisehirBusLine } from '@/lib/eskisehirBus';
import { slugify } from '@/lib/slugify';

export default function EskisehirBusList({ lines }: { lines: EskisehirBusLine[] }) {
  const [query, setQuery] = useState('');
  const terms = slugify(query).split('-').filter(Boolean);
  const matches = terms.length ? lines.filter(line => {
    const label = slugify(`${eskisehirLineLabel(line)} ${line.name}`);
    return terms.every(term => label.includes(term));
  }) : lines;

  return (
    <div>
      <label htmlFor="eskisehir-bus-search" className="sr-only">Eskişehir otobüs hatlarında ara</label>
      <input
        id="eskisehir-bus-search"
        type="search"
        value={query}
        onChange={event => setQuery(event.target.value)}
        placeholder="Hat numarası, rengi veya güzergâh ara"
        className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-gray-900 focus:border-brand-soft-blue focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/20 sm:max-w-lg"
      />
      <p role="status" className="my-3 text-sm text-gray-600">
        {matches.length ? `${matches.length} hat` : 'Aramanızla eşleşen otobüs hattı bulunamadı.'}
      </p>
      <ul className="grid gap-2 md:grid-cols-2">
        {matches.map(line => (
          <li key={line.slug}>
            <Link href={eskisehirBusLinePath(line.slug)} prefetch={false} className="flex h-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 hover:border-brand-soft-blue">
              <span className={`shrink-0 rounded-lg px-2 py-1 text-sm font-bold ${eskisehirLineBadgeClass(line.color)}`}>{eskisehirLineLabel(line)}</span>
              <span className="min-w-0 break-words text-sm font-medium text-gray-900">{line.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
