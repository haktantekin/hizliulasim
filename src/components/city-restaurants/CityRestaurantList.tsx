'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Clock3, ExternalLink, LoaderCircle, LocateFixed, MapPin, Phone, Route, Search, X } from 'lucide-react';

import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { rankCityRestaurants } from '@/lib/city-restaurant-location';
import type { CityRestaurant } from '@/lib/city-restaurants';
import { placeRoute } from '@/lib/maps/road-url';
import { slugify } from '@/lib/slugify';
import type { Coordinate } from '@/lib/transit/contracts';
import { formatTransitDistance } from '@/lib/transit/distance';

type LocationState =
  | { kind: 'idle' | 'locating' }
  | { kind: 'ready'; point: Coordinate }
  | { kind: 'error'; message: string };

const filterClass = 'min-h-11 w-full rounded-xl border border-gray-200 bg-white text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';
const linkClass = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

export default function CityRestaurantList({ restaurants, sourceUrl }: { restaurants: readonly CityRestaurant[]; sourceUrl: string }) {
  const [query, setQuery] = useState('');
  const [district, setDistrict] = useState('');
  const [location, setLocation] = useState<LocationState>({ kind: 'idle' });
  const activeRequest = useRef<AbortController | null>(null);
  const locating = location.kind === 'locating';
  const origin = location.kind === 'ready' ? location.point : null;
  useEffect(() => () => activeRequest.current?.abort(), []);

  function toggleLocation() {
    activeRequest.current?.abort();
    if (origin || locating) {
      setLocation({ kind: 'idle' });
      return;
    }
    if (!navigator.geolocation) {
      setLocation({ kind: 'error', message: 'Konum bu tarayıcıda kullanılamıyor. İlçe seçerek arayabilirsin.' });
      return;
    }
    const controller = new AbortController();
    activeRequest.current = controller;
    setLocation({ kind: 'locating' });
    requestCurrentPosition(navigator.geolocation, ({ coords }) => {
      setLocation({ kind: 'ready', point: [coords.latitude, coords.longitude] });
    }, error => {
      setLocation({ kind: 'error', message: error.code === 1
        ? 'Konum izni verilmedi. Lokanta adı veya ilçe ile arayabilirsin.'
        : 'Konum alınamadı. Tekrar deneyebilir veya ilçe seçebilirsin.' });
    }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 }, () => !controller.signal.aborted);
  }
  const ordered = useMemo(() => [...restaurants].sort((a, b) =>
    a.district.localeCompare(b.district, 'tr') || a.name.localeCompare(b.name, 'tr')), [restaurants]);
  const districts = [...new Set(ordered.map(({ district }) => district))];
  const searchTerms = slugify(query).split('-').filter(Boolean);
  const visible = rankCityRestaurants(ordered.filter((restaurant) => {
    if (district && restaurant.district !== district) return false;
    const text = slugify([restaurant.name, restaurant.district, restaurant.address].join(' '));
    return searchTerms.every((term) => text.includes(term));
  }), origin);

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

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={toggleLocation}
          className={`${linkClass} ${origin ? 'border-blue-200 bg-blue-50' : 'bg-white'}`}>
          {locating ? <LoaderCircle size={17} className="motion-safe:animate-spin" aria-hidden="true" />
            : origin ? <X size={17} aria-hidden="true" /> : <LocateFixed size={17} aria-hidden="true" />}
          {locating ? 'İptal' : origin ? 'Konumu kapat' : 'Konumumu kullan'}
        </button>
        <p role="status" className="text-sm text-gray-600">
          {locating ? 'Konum alınıyor…' : `${visible.length} lokanta${origin && visible.length ? ' · Yakından uzağa' : ''}`}
        </p>
        {location.kind === 'error' && <p role="alert" className="w-full text-sm text-red-800">{location.message}</p>}
      </div>
      {visible.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map(({ restaurant, point, distance }) => {
            const { id, name, address, district: area, hours, phone, mapUrl, sourceUrl: restaurantSource } = restaurant;
            const individualSource = restaurantSource !== sourceUrl ? restaurantSource : null;
            return (
              <li key={id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-gray-200 bg-white p-4">
                <div>
                  <h2 className="wrap-break-word font-semibold text-brand-dark-blue">{name}</h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-gray-600">
                    {area}
                    {distance !== null && <span className="font-semibold text-brand-soft-blue">{formatTransitDistance(distance)} kuş uçuşu</span>}
                    {origin && !point && <span>Konum bilgisi yok</span>}
                  </p>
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
                    {point && (
                      <Link href={placeRoute({ name, ...point })} prefetch={false} aria-label={`${name} için yol tarifi al`}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-brand-dark-blue px-3 text-sm font-semibold text-white hover:bg-brand-soft-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
                        <Route size={15} aria-hidden="true" /> Yol Tarifi
                      </Link>
                    )}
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
