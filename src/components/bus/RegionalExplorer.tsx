'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import TransitMap from '@/components/maps/TransitMap';
import { roadUrl } from '@/lib/maps/road-url';
import { kocaeliPath, norm, displayDate, type Line, type Section, type Period } from '@/lib/regional';
import Community from './RegionalCommunity';

const field =
  'w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-gray-900 sm:max-w-lg';
export function Places({ section }: { section: Section }) {
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState<number>();
  const { points, paths, addresses } = section;
  const terms = norm(query).split(/\s+/);
  const rows = points || paths || addresses || [];
  const matches = rows.filter((row) => {
    const name = norm(row.name + ' ' + ('detail' in row ? row.detail || '' : ''));
    return terms.every((s) => name.includes(s));
  });
  const selected = matches[focus ?? 0];
  const [limit, setLimit] = useState(70);
  const subset = matches.slice(0, limit);
  const mapPoints = points ? (matches.slice(0, Math.max(500, limit)) as typeof points) : [];
  const marker = points && focus != null ? mapPoints[focus] : undefined;
  return (
    <div>
      <input
        type="search"
        className={field}
        value={query}
        aria-label={section.label + ' içinde ara'}
        placeholder={
          paths ? 'Hat veya güzergâh ara' : points ? 'Ad, durak veya konum ara' : 'İlçe veya bayi ara'
        }
        onChange={(e) => {
          setQuery(e.target.value);
          setFocus(undefined);
          setLimit(70);
        }}
      />
      <p role="status" className="my-3 text-sm text-slate-600">
        {matches.length} sonuç {section.date && ' · Kaynak tarihi ' + displayDate(section.date)}
        {points && matches.length > mapPoints.length ? ' · Haritada ilk ' + mapPoints.length + ' sonuç' : ''}
      </p>
      {selected && (
        <div className={addresses ? '' : 'grid gap-3 lg:grid-cols-[1fr_2fr]'}>
          {!addresses && (
            <div className="lg:order-2">
              {paths && <p className="mb-2 text-sm font-semibold text-brand-dark-blue">{selected.name}</p>}
              <TransitMap
                label={section.label + ' haritası'}
                points={mapPoints}
                focus={marker}
                paths={'path' in selected ? [selected.path] : undefined}
              />
            </div>
          )}
          <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 bg-white">
            {subset.map((row, i) => {
              const active = paths ? i === (focus ?? 0) : i === focus;
              const text = (
                <>
                  <strong className="block text-brand-dark-blue">{row.name}</strong>
                  {'detail' in row && <span className="text-xs text-gray-600">{row.detail}</span>}
                </>
              );
              return (
                <li key={i}>
                  {addresses ? (
                    <div className="p-3 text-sm">{text}</div>
                  ) : (
                    <button
                      aria-pressed={active}
                      onClick={() => setFocus(active && !paths ? undefined : i)}
                      className="w-full p-3 text-left text-sm hover:bg-blue-50 aria-pressed:bg-blue-50"
                    >
                      {text}
                    </button>
                  )}
                  {active && marker?.url && (
                    <a
                      className="inline-block px-3 pb-3 text-sm font-semibold text-brand-dark-blue underline"
                      href={marker.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Durağa gelen araçlar
                    </a>
                  )}
                  {active && marker && (
                    <a
                      href={roadUrl(marker.lat, marker.lng, marker.name)}
                      className="inline-block px-3 pb-3 text-sm font-semibold text-brand-dark-blue underline"
                    >
                      Yol tarifi al
                    </a>
                  )}
                </li>
              );
            })}
            {matches.length > limit && (
              <li>
                <button
                  className="p-3 text-brand-dark-blue underline"
                  onClick={() => setLimit((n) => n + 100)}
                >
                  Daha fazla göster
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export function LineLinks({ lines }: { lines: Line[] }) {
  const [query, set] = useState('');
  const terms = norm(query).split(/\s+/);
  const matches = lines.filter((l) =>
    terms.every((t) => norm(l.code + ' ' + l.name + ' ' + l.mode).includes(t)),
  );
  return (
    <>
      <input
        type="search"
        className={field}
        value={query}
        onChange={(e) => set(e.target.value)}
        placeholder="Hat numarası veya güzergâh ara"
        aria-label="Hat ara"
      />
      <p className="my-3 text-sm text-slate-600" role="status">
        {matches.length} hat
      </p>
      <ul className="grid gap-2 md:grid-cols-2">
        {matches.map((line) => (
          <li key={line.slug}>
            <Link
              href={kocaeliPath + '/' + line.slug}
              prefetch={false}
              className="flex h-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 hover:border-brand-soft-blue"
            >
              <span className="rounded-lg bg-brand-soft-blue/10 px-2 py-1 text-sm font-bold text-brand-dark-blue">
                {line.code}
              </span>
              <span className="text-sm font-medium">{line.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function RegionalExplorer({
  city,
  name,
  lines,
  period,
  first,
}: {
  city: string;
  name: string;
  lines?: Line[];
  period?: Period;
  first?: string;
}) {
  const [sections, setSections] = useState<Section[]>();
  const [failure, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const [active, setActive] = useState(first);
  const official = ['canakkale', 'kocaeli', 'kutahya', 'balikesir', 'denizli'].includes(city);
  useEffect(() => {
    if (!official) return;
    const abort = new AbortController();
    fetch('/api/bolgesel/' + city, { signal: abort.signal })
      .then((res) => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then((data) => {
        if (!abort.signal.aborted) setSections(data);
      })
      .catch(() => {
        if (!abort.signal.aborted) fail(true);
      });
    return () => abort.abort();
  }, [city, attempt, official]);
  const modes = [...new Set(lines?.map((l) => l.mode))];
  const tabs = [...modes, ...(sections || []).map((s) => s.label), ...(period ? ['Hatlar'] : [])];
  const chosen = failure && period ? 'Hatlar' : active || tabs[0];
  const section = sections?.find((s) => s.label === chosen);
  return (
    <div>
      {tabs.length > 1 && (
        <nav aria-label={name + ' ulaşımı'} className="mb-4 flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab}
              onClick={() => setActive(tab)}
              aria-pressed={tab === chosen}
              className="min-h-11 rounded-xl border border-gray-200 bg-white px-4 text-sm font-semibold text-brand-dark-blue aria-pressed:bg-brand-dark-blue aria-pressed:text-white"
            >
              {tab}
            </button>
          ))}
        </nav>
      )}
      {failure ? (
        <button
          className="mb-3 text-sm underline"
          onClick={() => {
            fail(false);
            retry((n) => n + 1);
          }}
        >
          Konumlar yüklenemedi. Yeniden dene
        </button>
      ) : official && !sections && !lines ? (
        <p role="status">Konumlar yükleniyor…</p>
      ) : null}
      {section && <Places key={section.label} section={section} />}
      {modes.includes(chosen) && lines && (
        <LineLinks key={chosen} lines={lines.filter((l) => l.mode === chosen)} />
      )}
      {chosen === 'Hatlar' && period && (!official || sections || failure) && (
        <Community slug={city} name={name} period={period} />
      )}
    </div>
  );
}
