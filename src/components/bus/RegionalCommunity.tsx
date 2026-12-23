'use client';

import { useState, useEffect } from 'react';
import GaziantepDetail from '@/app/otobus-hatlari/gaziantep/[hatKodu]/GaziantepDetail';
import { norm, type Period } from '@/lib/regional';

import { directory, type CommunityLine } from '../../lib/assistant/community';
function tr(day: string) {
  return day.slice(6) + '.' + day.slice(4, 6) + '.' + day.slice(0, 4);
}
export default function Community({ slug, name, period }: { slug: string; name: string; period: Period }) {
  const [data, setData] = useState<CommunityLine[]>();
  const [query, setQuery] = useState('');
  const [selected, select] = useState<CommunityLine>();
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 30000);
    let active = true;
    directory(slug, ac.signal, period)
      .then((d) => {
        if (active) setData(d);
      })
      .catch(() => {
        if (active) fail(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      ac.abort();
    };
  }, [slug, attempt, period]);
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' })
    .format(new Date())
    .replaceAll('-', '');
  const expired = now < period.start || now > period.end;
  const terms = norm(query).split(/\s+/);
  const matches = data?.filter((l) => terms.every((t) => norm(l.short + ' ' + l.long).includes(t)));
  return (
    <>
      <p className="mb-4 rounded-xl bg-blue-50 p-3 text-sm text-brand-dark-blue">
        KentKart verilerinden hazırlanan{' '}
        <a
          className="underline"
          href={'https://egezenn.github.io/kk-gtfs/map/details.html?city=' + slug}
          target="_blank"
          rel="noopener noreferrer"
        >
          topluluk haritası
        </a>{' '}
        ·{' '}
        <a className="underline" href="https://github.com/Egezenn/kk-gtfs#license">
          kk-gtfs
        </a>
        <span className="mt-1 block">
          {expired
            ? 'Tarifenin geçerlilik süresi dışında olduğumuz için saatler gizlendi.'
            : 'Planlı kalkışlar · ' + tr(period.start) + ' – ' + tr(period.end) + '.'}{' '}
          Kapsam kısmi olabilir. Yolculuk öncesi işletmeciden kontrol edin.
        </span>
      </p>
      {error ? (
        <button
          className="rounded-xl border bg-white p-3"
          onClick={() => {
            fail(false);
            retry((i) => i + 1);
          }}
        >
          Hatlar alınamadı. Yeniden dene
        </button>
      ) : !matches ? (
        <p role="status">Hatlar ve duraklar yükleniyor…</p>
      ) : selected ? (
        <div>
          <button
            className="mb-3 text-sm font-semibold text-brand-dark-blue underline"
            onClick={() => select(undefined)}
          >
            ← Hat listesine dön
          </button>
          <h2 className="mb-3 font-bold text-brand-dark-blue">
            {selected.short} · {selected.long}
          </h2>
          <GaziantepDetail
            city={name}
            code={selected.short}
            bus={false}
            directions={
              expired ? selected.directions.map((d) => ({ ...d, week: [[], [], []] })) : selected.directions
            }
          />
        </div>
      ) : (
        <>
          <input
            aria-label="Hat ara"
            type="search"
            placeholder="Hat numarası veya güzergâh ara"
            className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base sm:max-w-lg"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <p role="status" className="my-3 text-sm text-gray-600">
            {matches.length} hat
          </p>
          <ul className="grid gap-2 md:grid-cols-2">
            {matches.map((l) => (
              <li key={l.id}>
                <button
                  onClick={() => select(l)}
                  className="flex h-full w-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-left hover:border-brand-soft-blue"
                >
                  <strong className="rounded-lg bg-brand-soft-blue/10 px-2 py-1 text-sm text-brand-dark-blue">
                    {l.short}
                  </strong>
                  <span className="text-sm font-medium">{l.long}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
