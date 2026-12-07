'use client';

import { useMemo, useState } from 'react';
import { Clock3, ExternalLink, MapPin, Phone, Search } from 'lucide-react';

import type { CityRestaurant } from '@/lib/city-restaurants';
import { slugify } from '@/lib/slugify';

const filterClass = 'min-h-11 w-full rounded-xl border border-gray-200 bg-white text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';
const linkClass = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

export default function CityRestaurantList({ restaurants, sourceUrl }: { restaurants: readonly CityRestaurant[]; sourceUrl: string }) {
  const [query, setQuery] = useState('');
  const [district, setDistrict] = useState('');
  const ordered = useMemo(() => [...restaurants].sort((a, b) =>
    a.district.localeCompare(b.district, 'tr') || a.name.localeCompare(b.name, 'tr')), [restaurants]);
  const districts = [...new Set(ordered.map(({ district }) => district))];
  const searchTerms = slugify(query).split('-').filter(Boolean);
  const visible = ordered.filter((restaurant) => {
    if (district && restaurant.district !== district) return false;
    const text = slugify([restaurant.name, restaurant.district, restaurant.address].join(' '));
    return searchTerms.every((term) => text.includes(term));
  });

  return (
    <section aria-label="Kent lokantaları">
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,15rem)]">
        <label className="grid min-w-0 gap-1 text-sm font-semibold text-gray-700">
          Lokanta ara
          <span className="relative">
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-500" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Lokanta adı veya adres"
              className={`${filterClass} pr-3 pl-9 font-normal`}
            />
          </span>
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold text-gray-700">
          İlçe
          <select className={`${filterClass} px-3 font-normal`} value={district} onChange={(event) => setDistrict(event.target.value)}>
            <option value="">Tüm ilçeler</option>
            {districts.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      </div>

      <p role="status" className="mb-3 text-sm text-gray-600">{visible.length} lokanta</p>
      {visible.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map(({ id, name, address, district: location, hours, phone, mapUrl, sourceUrl: restaurantSource }) => {
            const individualSource = restaurantSource !== sourceUrl ? restaurantSource : null;
            return (
              <li key={id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-gray-200 bg-white p-4">
                <div>
                  <h2 className="wrap-break-word font-semibold text-brand-dark-blue">{name}</h2>
                  <p className="mt-0.5 text-sm text-gray-600">{location}</p>
                </div>
                <p className="flex items-start gap-2 text-sm text-gray-700">
                  <MapPin size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-soft-blue" />
                  <span className="min-w-0 wrap-break-word">{address}</span>
                </p>
                {hours && (
                  <p className="flex items-start gap-2 text-sm text-gray-700">
                    <Clock3 size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-soft-blue" />
                    <span className="min-w-0 wrap-break-word">{hours}</span>
                  </p>
                )}
                {phone && (
                  <p className="flex items-start gap-2 text-sm text-gray-700">
                    <Phone size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-soft-blue" />
                    <span className="min-w-0 wrap-break-word">{phone}</span>
                  </p>
                )}
                {(mapUrl || individualSource) && (
                  <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    {mapUrl && (
                      <a href={mapUrl} target="_blank" rel="noopener noreferrer" aria-label={`${name} konumunu haritada aç`} className={linkClass}>
                        <MapPin size={15} aria-hidden="true" /> Haritada aç
                      </a>
                    )}
                    {individualSource && (
                      <a href={individualSource} target="_blank" rel="noopener noreferrer" aria-label={`${name} resmî kaynağı`} className={linkClass}>
                        <ExternalLink size={14} aria-hidden="true" /> Resmî kaynak
                      </a>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-700">
          <p>Aramanıza uygun kent lokantası bulunamadı.</p>
          <button type="button" className="mt-2 min-h-11 font-semibold text-brand-soft-blue underline underline-offset-2" onClick={() => { setDistrict(''); setQuery(''); }}>
            Filtreleri temizle
          </button>
        </div>
      )}
    </section>
  );
}
