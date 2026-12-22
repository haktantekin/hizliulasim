'use client';

import { useMemo, useState } from 'react';
import type { FerryCatalog } from '@/lib/openTransitCatalogs';
import TransitMap from '@/components/maps/TransitMap';

const preferredLine = 'Kadıköy-Karaköy-Beşiktaş';
const field =
  'mt-1 w-full min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-base font-normal sm:text-sm';
const normalize = (value: string) =>
  value.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim();

export default function IstanbulFerries({ data }: { data: FerryCatalog }) {
  const names = useMemo(() => [...new Set(data.lines.map(l => l.name))], [data.lines]);
  const [requested, setName] = useState(preferredLine);
  const name = names.includes(requested) ? requested : names[0];
  const [route, setRoute] = useState(0);
  const [pier, setPier] = useState('');
  const [search, setSearch] = useState('');
  const options = data.lines.filter((l) => l.name === name);
  const selectedIndex = options[route] ? route : 0;
  const selected = options[selectedIndex];
  const pathsByRoute = useMemo(() => new Map(data.lines.map(line => [line, [line.path]])), [data.lines]);
  const paths = pathsByRoute.get(selected);
  const focus = data.piers.find((p) => p.name === pier);
  const matches = data.piers.filter((p) => normalize(p.name).includes(normalize(search)));
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        İBB haritasında {names.length} hat ve {data.piers.length} iskele bulunuyor. Sezonluk ve hizmet dışı
        hatlar da yer alabilir. Yolculuktan önce işletmecinin güncel tarifesini kontrol edin.
      </p>
      <div className="grid gap-3 text-sm font-semibold md:grid-cols-2">
        <label className="min-w-0">
          Vapur hattı
          <select
            className={field}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setRoute(0);
              setPier('');
            }}
          >
            {names.map((n) => (
              <option key={n} value={n}>
                {n.replaceAll('-', ' – ')}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          Güzergâh
          <select
            className={field}
            value={selectedIndex}
            onChange={(e) => {
              setRoute(Number(e.target.value));
              setPier('');
            }}
          >
            {options.map((v, i) => (
              <option key={i} value={i}>
                {i + 1} · {v.route}
              </option>
            ))}
          </select>
        </label>
      </div>
      {selected && (
        <section className="rounded-xl border border-blue-100 bg-blue-50 p-4">
          <h2 className="text-sm font-semibold text-brand-dark-blue">
            {selected.operator} · {selected.name}
          </h2>
          <p className="mt-1 text-sm leading-6">{selected.route.replaceAll('-', ' → ')}</p>
        </section>
      )}
      <TransitMap
        label="İstanbul vapur güzergâhı ve iskele konumları"
        paths={paths}
        points={data.piers}
        focus={focus}
      />
      <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <span>Mavi çizgi seçilen güzergâhı, yeşil noktalar bölgedeki tüm iskeleleri gösterir.</span>
        {focus && (
          <button className="font-semibold text-brand-dark-blue underline" onClick={() => setPier('')}>
            Hatta dön
          </button>
        )}
        <a
          className="font-semibold text-brand-dark-blue underline"
          href="https://sehirhatlari.istanbul/tr/seferler"
          target="_blank"
          rel="noopener noreferrer"
        >
          Şehir Hatları seferleri
        </a>
      </div>
      <label className="block text-sm font-semibold">
        İskele ara
        <input
          type="search"
          className={field}
          placeholder="Örneğin Kadıköy"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPier('');
          }}
        />
      </label>
      <div className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
        {matches.map((p) => (
          <button
            key={p.name}
            aria-pressed={p.name === pier}
            className="rounded-lg border border-gray-200 bg-white p-3 text-left text-sm aria-pressed:border-blue-500 aria-pressed:bg-blue-50"
            onClick={() => setPier(p.name)}
          >
            {p.name}
          </button>
        ))}
        {!matches.length && <p role="status">Eşleşen iskele yok.</p>}
      </div>
    </div>
  );
}
