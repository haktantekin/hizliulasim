import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { cityMinibuses, type CityMinibus, type Province } from '@/services/cityMinibuses';
import { CityDirections, CityLineList } from './CityMinibusControls';

const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
const root = '/minibus-hatlari';
const card = 'space-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm leading-6 text-gray-800';

async function resolve(city: Province, slug?: string) {
  const data = await cityMinibuses(city);
  const line = slug ? data.lines.find((l) => l.slug === slug && !l.listing) : undefined;
  if (slug && !line) notFound();
  return { line, data };
}

export async function cityMinibusMetadata(city: Province, slug?: string): Promise<Metadata> {
  const { line } = await resolve(city, slug);
  const title = line ? city.name + ' ' + line.name + ' | ' + line.kind : city.name + ' Minibüs Hatları';
  const description = line
    ? city.name + ' ' + line.name + ' hattı. ' + city.scope
    : city.name + ' minibüs ve dolmuş hatları. ' + city.scope;
  const canonical = base + root + '/' + city.slug + (slug ? '/' + slug : '');
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: canonical, locale: 'tr_TR', siteName: 'Hızlı Ulaşım' },
  };
}

function Source({ url, label }: { url: string; label: string }) {
  return (
    <a
      className="inline-flex items-center gap-1 text-sm font-semibold text-brand-soft-blue hover:underline"
      target="_blank"
      rel="noopener noreferrer"
      href={url}
    >
      {label}
      <ExternalLink size={14} aria-hidden />
    </a>
  );
}

function Details({ line }: { line: CityMinibus }) {
  return (
    <>
      {line.season && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          Bu tarife {line.season} dönemi için yayımlandı. Yolculuk öncesinde güncel saatleri kontrol edin.
        </p>
      )}
      {line.routes?.length ? <CityDirections key={line.slug} routes={line.routes} /> : null}
      {line.tables?.map((table, i) => (
        <section key={i}>
          <h2 className="mb-3 text-lg font-semibold">
            Sefer bilgileri{line.tables!.length > 1 ? ' ' + (i + 1) : ''}
          </h2>
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white" tabIndex={0}>
            <table className="w-full text-center text-sm tabular-nums">
              <tbody>
                {table.map((row, j) => (
                  <tr key={j} className="border-b border-gray-100 last:border-none even:bg-gray-50">
                    {row.map(([value, colSpan, rowSpan], k) => {
                      const Cell = j === 0 ? 'th' : 'td';
                      return (
                        <Cell
                          key={k}
                          rowSpan={rowSpan}
                          colSpan={colSpan}
                          className={
                            j === 0
                              ? 'bg-blue-50 px-3 py-3 text-xs text-brand-soft-blue'
                              : 'min-w-20 px-3 py-2'
                          }
                        >
                          {value}
                        </Cell>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {line.blocks?.map((block, i) => (
        <section key={i} className={card}>
          <h2 className="text-base font-semibold text-brand-soft-blue">{block.title}</h2>
          {block.rows.map((row, j) => (
            <p key={j} className="break-words tabular-nums">
              {row.replace(/(\d[.:]\d{2})-(?=\d)/g, '$1 · ')}
            </p>
          ))}
        </section>
      ))}
      {line.notes?.length ? (
        <section className={card}>
          <h2 className="text-base font-semibold text-brand-soft-blue">
            {line.season || line.slug === 'mustafapasa-urgup'
              ? 'Kalkış saatleri ve sefer bilgileri'
              : 'Güzergâh bilgileri'}
          </h2>
          {line.notes.map((note, i) => (
            <p key={i} className="break-words">
              {note}
            </p>
          ))}
        </section>
      ) : null}
      {line.maps?.length ? (
        <div className="flex flex-wrap gap-4">
          {line.maps.map((url, i) => (
            <Source key={i} url={url} label={'Belediye güzergâh haritası ' + (i + 1)} />
          ))}
        </div>
      ) : null}
    </>
  );
}

export default async function CityMinibusPage({ city, slug }: { city: Province; slug?: string }) {
  const { line, data } = await resolve(city, slug);
  const home = root + '/' + city.slug;
  const sources = line ? [line] : Array.from(new Map(data.lines.map((l) => [l.publisher, l])).values());
  const checked = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'Europe/Istanbul' }).format(
    new Date(data.checked),
  );
  return (
    <div className="container mx-auto max-w-4xl space-y-5 px-4 py-8">
      <header>
        <h1 className="text-xl font-bold text-brand-soft-blue">
          {line ? line.name : city.name + ' Minibüs Hatları'}
        </h1>
        {line && (
          <p className="mt-1 text-sm font-medium">
            {city.name} · {line.kind}
          </p>
        )}
        {(!line || city.slug === 'konya') && <p className="mt-2 text-sm text-gray-600">{city.scope}</p>}
      </header>
      <Breadcrumb
        items={[
          { label: 'Minibüs Hatları', href: root },
          { label: city.name, href: line ? home : undefined },
          ...(line ? [{ label: line.name }] : []),
        ]}
      />
      {line ? (
        <Details line={line} />
      ) : (
        <CityLineList
          city={city.slug}
          lines={data.lines.map(({ name, kind, slug, url, listing }) => ({ name, kind, slug, url, listing }))}
        />
      )}
      <footer className="space-y-2 rounded-xl bg-slate-50 p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {sources.map((s) =>
            line || s.listing || s.schedule ? (
              <Source key={s.publisher} url={s.schedule && !line ? s.schedule : s.url} label={s.publisher} />
            ) : (
              <span key={s.publisher} className="text-sm font-medium">
                {s.publisher}
              </span>
            ),
          )}
          {line?.schedule && <Source url={line.schedule} label="Saatlerin kaynağı" />}
          {line?.fares && <Source url={line.fares} label="Ücret tarifesi" />}
        </div>
        <p className="text-xs text-gray-600">Son kaynak kontrolü · {checked}</p>
      </footer>
      {line && (
        <Link
          className="inline-flex items-center gap-2 text-sm font-semibold text-brand-soft-blue"
          href={home}
        >
          <ArrowLeft size={16} />
          {city.name} minibüs hatları
        </Link>
      )}
    </div>
  );
}
