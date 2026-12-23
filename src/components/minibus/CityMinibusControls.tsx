'use client';
import { useState } from 'react';
import Link from 'next/link';
import { BusFront, ExternalLink, Search } from 'lucide-react';
import TransitMap from '@/components/maps/TransitMap';
import type { CityMinibus, MinibusDirection } from '@/services/cityMinibuses';
import { slugify } from '@/lib/slugify';
import MinibusLinkStatus from './MinibusLinkStatus';

type Entry = Pick<CityMinibus, 'slug' | 'name' | 'kind' | 'url' | 'listing'>;

export function CityLineList({ city, lines }: { city: string; lines: Entry[] }) {
  const [term, setTerm] = useState('');
  const query = slugify(term);
  const visible = lines.filter((l) => slugify(l.name + ' ' + l.kind).includes(query));
  const groups = Array.from(new Set(visible.map((l) => l.kind)));
  const style = 'group flex items-center gap-3 px-4 py-3 text-sm hover:bg-gray-50';
  return (
    <div className="space-y-6">
      {lines.length > 1 && (
        <label className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-gray-500 focus-within:border-brand-light-blue">
          <Search size={18} aria-hidden />
          <input
            type="search"
            aria-label="Hat ara"
            placeholder="Hat adı veya numarası ara"
            className="min-w-0 flex-1 text-sm text-gray-900 outline-none"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
      )}
      {!visible.length && <p role="status">Aramanızla eşleşen hat bulunamadı.</p>}
      {groups.map((kind) => {
        const rows = visible.filter((l) => l.kind === kind);
        return (
          <section key={kind}>
            <h2 className="mb-3 flex items-baseline justify-between gap-4 text-lg font-semibold">
              {kind} hatları <span className="text-xs font-normal text-gray-500">{rows.length} hat</span>
            </h2>
            <div className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
              {rows.map((line) => {
                const parts = line.name.split(' · ');
                const code = parts.length === 2 && /^[A-Z0-9]{1,5}$/.test(parts[0]) ? parts[0] : '';
                const content = (
                  <>
                    <span className="flex min-w-12 justify-center rounded-md bg-brand-soft-blue px-2 py-1 text-xs font-bold text-white">
                      {code || <BusFront size={16} aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1 text-gray-800 group-hover:text-brand-soft-blue">
                      {code ? parts[1] : line.name}
                      {line.listing && (
                        <span className="block text-xs text-gray-500">
                          {city === 'rize' ? 'Saat bilgisi yayımlanmamış · ' : ''}Kaynağı aç
                        </span>
                      )}
                    </span>
                  </>
                );
                return line.listing ? (
                  <a
                    className={style}
                    key={line.slug}
                    href={line.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {content}
                    <ExternalLink size={16} />
                  </a>
                ) : (
                  <Link
                    key={line.slug}
                    href={'/minibus-hatlari/' + city + '/' + line.slug}
                    prefetch={false}
                    className={style}
                  >
                    {content}
                    <MinibusLinkStatus />
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function CityDirections({ routes }: { routes: MinibusDirection[] }) {
  const [index, setIndex] = useState(0);
  const [stop, setStop] = useState<number>();
  const current = routes[index];
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">
        {current.paths.length ? 'Güzergâh haritası' : 'Durak haritası'}
      </h2>
      {routes.length > 1 && (
        <label className="block text-sm font-semibold">
          Yön ve güzergâh
          <select
            className="mt-2 block w-full rounded-xl border border-gray-200 bg-white p-3 text-sm font-normal"
            value={index}
            onChange={(e) => {
              setIndex(Number(e.target.value));
              setStop(undefined);
            }}
          >
            {routes.map((r, i) => (
              <option key={i} value={i}>
                {i + 1}. {r.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <TransitMap
        label={current.label + ' haritası'}
        points={current.stops}
        paths={current.paths}
        focus={stop === undefined ? undefined : current.stops[stop]}
      />
      {current.stops.length > 0 ? (
        <>
          <h3 className="font-semibold">Duraklar ({current.stops.length})</h3>
          <ol className="max-h-80 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 bg-white">
            {current.stops.map((s, i) => (
              <li key={i}>
                <button
                  type="button"
                  aria-pressed={stop === i}
                  className="flex w-full gap-3 px-4 py-3 text-left text-sm hover:bg-gray-50 aria-pressed:bg-blue-50"
                  onClick={() => setStop(i === stop ? undefined : i)}
                >
                  <span className="font-semibold text-brand-soft-blue">{i + 1}.</span>
                  {s.name}
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="text-sm text-gray-600">Bu yönde durak listesi yayımlanmamış.</p>
      )}
    </section>
  );
}
