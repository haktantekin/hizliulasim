'use client';
import { useState, useEffect } from 'react';
import {
  norm,
  operators,
  type Operator,
  type OperatorDirection,
  type Directory,
  type Entry,
} from '@/lib/regional';
import { Places } from './RegionalExplorer';
import TransitMap from '@/components/maps/TransitMap';

const tab =
  'min-h-11 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-brand-dark-blue aria-pressed:bg-brand-dark-blue aria-pressed:text-white';
const field =
  'w-full min-w-0 rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-gray-900 sm:max-w-lg';
const link = 'text-sm font-semibold text-brand-dark-blue underline';
const card =
  'block h-full w-full rounded-xl border border-gray-200 bg-white p-4 text-left text-sm font-semibold text-brand-dark-blue hover:border-brand-soft-blue';
const external = { target: '_blank', rel: 'noopener noreferrer' };

function Result({ entry }: { entry: Entry }) {
  return (
    <a href={entry.url} {...external} className={card}>
      {entry.name} ↗
      {entry.detail && <span className="mt-1 block text-xs font-normal text-slate-600">{entry.detail}</span>}
    </a>
  );
}
function Directions({ directions }: { directions: OperatorDirection[] }) {
  const [index, select] = useState(0);
  const [stop, focus] = useState<number>();
  const current = directions[index];
  const { week, path, points } = current;
  return (
    <>
      <div className="my-4 flex flex-wrap gap-2">
        {directions.map((d, i) => (
          <button
            className={tab}
            key={i}
            aria-pressed={index === i}
            onClick={() => {
              select(i);
              focus(undefined);
            }}
          >
            {d.label}
          </button>
        ))}
      </div>
      {week.flat().length > 0 ? (
        <div className="mb-4 grid gap-2 md:grid-cols-3">
          {week.map((times, i) => (
            <div className="rounded-xl border border-gray-200 bg-white p-3" key={i}>
              <h3 className="font-semibold">{['Hafta içi', 'Cumartesi', 'Pazar'][i]}</h3>
              <p className="mt-1 text-sm leading-7 tabular-nums text-slate-700">
                {times.join(' · ') || 'Saat bilgisi yok'}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mb-4 text-sm">Sefer saatleri için işletmenin hat sayfasını kontrol edin.</p>
      )}
      {points.length > 0 ? (
        <div className="grid gap-3 lg:grid-cols-[1fr_2fr]">
          <div className="lg:order-2">
            <TransitMap
              label="Hat haritası"
              paths={path.length ? [path] : undefined}
              points={points}
              focus={stop === undefined ? undefined : points[stop]}
            />
          </div>
          <div>
            <h3 className="mb-2 font-semibold">{points.length} durak</h3>
            <ol className="max-h-80 divide-y divide-gray-100 overflow-y-auto rounded-xl border bg-white">
              {points.map((p, i) => (
                <li key={i}>
                  <button
                    className="w-full p-3 text-left text-sm hover:bg-blue-50 aria-pressed:bg-blue-50"
                    aria-pressed={stop === i}
                    onClick={() => focus(i === stop ? undefined : i)}
                  >
                    {i + 1}. {p.name}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : (
        <p className="text-sm">Bu yön için durak bilgisi alınamadı.</p>
      )}
    </>
  );
}
function Detail({ city, entry, back }: { city: Operator; entry: Entry; back: () => void }) {
  const [data, set] = useState<OperatorDirection[]>();
  useEffect(() => {
    const abort = new AbortController();
    fetch('/api/bolgesel/' + city + '/' + entry.id, { signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return (await r.json()).directions;
      })
      .then(set)
      .catch(() => {
        if (!abort.signal.aborted) set([]);
      });
    return () => abort.abort();
  }, [city, entry.id]);
  return (
    <section>
      <button className={tab} onClick={back}>
        ← Hatlara dön
      </button>
      <h2 className="my-3 text-lg font-bold text-brand-dark-blue">{entry.name}</h2>
      <a href={entry.url} {...external} className={link}>
        İşletmenin hat sayfası ↗
      </a>
      {city === 'trabzon' && (
        <a
          href={'https://ulasim.trabzon.bel.tr/Web/HatSaat?hatIdler=' + entry.id}
          {...external}
          className={link + ' ml-3'}
        >
          AKUS sefer saatleri ↗
        </a>
      )}
      {data?.length ? (
        <Directions directions={data} />
      ) : (
        <p role="status" className="mt-4 text-sm">
          {data
            ? 'Hat bilgileri şu an alınamadı. İşletmenin hat sayfasından kontrol edebilirsiniz.'
            : 'Sefer saatleri ve duraklar yükleniyor…'}
        </p>
      )}
    </section>
  );
}

function LineSearch() {
  const [code, change] = useState('');
  const [result, set] = useState<Entry[] | null>();
  const [busy, loading] = useState(false);
  return (
    <section className="mb-5">
      <form
        className="mb-2 flex max-w-lg gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          loading(true);
          try {
            const r = await fetch('/api/bolgesel/kayseri/' + encodeURIComponent(code.trim()));
            if (!r.ok) throw Error();
            set((await r.json()).items);
          } catch {
            set(null);
          } finally {
            loading(false);
          }
        }}
      >
        <input
          className={field}
          type="search"
          placeholder="Hat numarası (ör. 100)"
          aria-label="Kayseri hat numarası"
          minLength={2}
          maxLength={6}
          required
          pattern="(?=.*[0-9])[a-zA-Z0-9\-]{2,6}"
          value={code}
          disabled={busy}
          onChange={(e) => {
            change(e.target.value);
            set(undefined);
          }}
        />
        <button disabled={busy} className={tab}>
          {busy ? 'Aranıyor…' : 'Hat ara'}
        </button>
      </form>
      {result?.length
        ? result.map((x, i) => <Result key={i} entry={x} />)
        : result !== undefined && (
            <p role="status" className="py-2 text-sm">
              {result ? 'Hat bulunamadı.' : 'Arama servisine erişilemedi.'}
            </p>
          )}
      <div className="my-3 flex flex-wrap gap-4">
        <a className={link} {...external} href="https://www.kayseriulasim.com/hatlar/otobus">
          Otobüs ve durak sorgulama ↗
        </a>
        <a className={link} {...external} href="https://www.kayseriulasim.com/hatlar/tramvay">
          Tramvay hatları ↗
        </a>
      </div>
    </section>
  );
}
function Entries({ items, city, label }: { items: Entry[]; city: Operator; label: string }) {
  const [query, change] = useState('');
  const [entry, open] = useState<Entry>();
  const terms = norm(query).split(/\s+/);
  const matches = items.filter((x) => terms.every((t) => norm(x.name + ' ' + x.detail).includes(t)));
  if (entry) return <Detail city={city} entry={entry} back={() => open(undefined)} />;
  return (
    <>
      {label === 'Sefer belgeleri' && (
        <p className="mb-3 text-sm text-slate-600">
          Belediye arşivinde önceki dönemlere ait belgeler de bulunuyor. Seyahatten önce belgenin geçerlilik
          tarihini kontrol edin.
        </p>
      )}
      {label === 'Havalimanı servisi' && (
        <p className="mb-3 text-sm text-slate-600">
          Belediyeye göre uçuş rötarlarında servis kalkış saatleri değişmiyor.
        </p>
      )}
      <input
        className={field}
        type="search"
        aria-label={label + ' içinde ara'}
        placeholder={items[0].id ? 'Hat numarası veya güzergâh ara' : label + ' içinde ara'}
        value={query}
        onChange={(e) => change(e.target.value)}
      />
      <p role="status" className="my-3 text-sm text-slate-600">
        {matches.length} sonuç
      </p>
      <ul className="grid gap-2 md:grid-cols-2">
        {matches.map((x, i) => (
          <li key={i}>
            {x.id ? (
              <button
                className={card}
                onClick={() => {
                  open(x);
                  window.scrollTo(0, 0);
                }}
              >
                {x.name} →
              </button>
            ) : (
              <Result entry={x} />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
export default function OperatorExplorer({ city, directory }: { city: Operator; directory: Directory }) {
  const [index, select] = useState(0);
  const group = directory.groups[index];
  return (
    <>
      {city === 'kayseri' && <LineSearch />}
      {directory.groups.length > 1 && (
        <nav className="mb-4 flex flex-wrap gap-2" aria-label={operators[city][0] + ' ulaşımı'}>
          {directory.groups.map((g, i) => (
            <button key={g.label} onClick={() => select(i)} aria-pressed={index === i} className={tab}>
              {g.label}
            </button>
          ))}
        </nav>
      )}
      {group.points ? (
        <Places key={index} section={{ label: group.label, points: group.points, date: '' }} />
      ) : (
        <Entries key={index} city={city} label={group.label} items={group.items!} />
      )}
      {city === 'bursa' && (
        <div className="mt-5 flex flex-wrap gap-4">
          <a href="https://www.burulas.com.tr/gundem/duyurular" className={link} {...external}>
            Tüm duyurular ↗
          </a>
          <a href="https://www.burulas.com.tr/hizmetler/otobus" className={link} {...external}>
            Otobüs bilgileri ↗
          </a>
          <a href="https://budo.burulas.com.tr/tr/Budo/VoyageTime" className={link} {...external}>
            BUDO sefer saatleri ↗
          </a>
        </div>
      )}
    </>
  );
}
