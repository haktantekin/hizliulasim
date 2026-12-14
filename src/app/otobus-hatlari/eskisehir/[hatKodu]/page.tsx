import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import {
  ESKISEHIR_BUS_PATH, eskisehirBusLinePath, eskisehirLineLabel, type EskisehirBusDirection,
} from '@/lib/eskisehirBus';
import { slugify } from '@/lib/slugify';
import { getEskisehirBusLine } from '@/services/eskisehir-bus';

type Props = { params: Promise<{ hatKodu: string }> };

const dateFormatter = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'UTC' });

function formatDirection({ id, name }: EskisehirBusDirection): string {
  if (/(?:^|-)(?:yonu|gidis|donus)(?:-|$)/.test(slugify(name))) return name;
  return `${id === 'outbound' ? 'Gidiş' : 'Dönüş'} · ${name}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hatKodu } = await params;
  const line = await getEskisehirBusLine(hatKodu);
  if (!line) notFound();
  const label = eskisehirLineLabel(line);
  return {
    title: buildCityBusDetailHeadings('Eskişehir', label).title,
    description: `Eskişehir ${label} (${line.name}) otobüsünün gidiş-dönüş hareket saatleri ve güzergâhı.`,
    alternates: { canonical: eskisehirBusLinePath(line.slug) },
  };
}

export default async function EskisehirBusDetailPage({ params }: Props) {
  await connection();
  const { hatKodu } = await params;
  const line = await getEskisehirBusLine(hatKodu);
  if (!line) notFound();
  const label = eskisehirLineLabel(line);
  const headings = buildCityBusDetailHeadings('Eskişehir', label);

  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">{headings.line}</h1>
      <p className="mt-2 text-sm text-gray-600">{line.name}</p>
      <Breadcrumb className="my-4" items={[
        { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
        { label: 'Eskişehir', href: ESKISEHIR_BUS_PATH },
        { label },
      ]} />

      {line.updatedAt && (
        <p className="mb-5 text-xs text-gray-600">
          Belediye tarife güncellemesi <time dateTime={line.updatedAt}>{dateFormatter.format(new Date(`${line.updatedAt}T00:00:00Z`))}</time>
        </p>
      )}

      <section aria-labelledby="eskisehir-schedule" className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <h2 id="eskisehir-schedule" className="mb-4 text-lg font-semibold text-gray-900">{headings.schedule}</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {line.directions.map(direction => (
            <div key={direction.id} className="min-w-0 rounded-lg border border-gray-200 p-3">
              <h3 className="mb-3 break-words text-sm font-semibold text-brand-dark-blue">{formatDirection(direction)}</h3>
              {direction.schedules.length ? direction.schedules.map(({ label: day, departures }, dayIndex) => (
                <details key={`${day}-${dayIndex}`} open={dayIndex === 0} className="border-t border-gray-100 py-2">
                  <summary className="cursor-pointer text-sm font-medium text-gray-900">{day}</summary>
                  {departures.length ? (
                    <ul className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                      {departures.map(({ time, note }, index) => (
                        <li key={`${time}-${index}`} className="min-w-0 break-words rounded bg-gray-50 px-2 py-1.5 text-center text-gray-700">
                          <span className="block font-mono text-sm">{time}</span>
                          {note && <span className="block text-xs leading-tight">{note}</span>}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-sm text-gray-600">Bu gün için kalkış saati yayımlanmamış.</p>}
                </details>
              )) : <p className="text-sm text-gray-600">Bu yönde kalkış saati yayımlanmamış.</p>}
            </div>
          ))}
        </div>
        {line.notes.length > 0 && (
          <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
            <h3 className="font-semibold">Hat notları</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {line.notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
            </ul>
          </div>
        )}
      </section>

      <section aria-labelledby="eskisehir-route" className="mt-5 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <h2 id="eskisehir-route" className="mb-4 text-lg font-semibold text-gray-900">{headings.route}</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {line.directions.map(direction => (
            <div key={direction.id} className="min-w-0 rounded-lg border border-gray-200 p-3">
              <h3 className="mb-3 break-words text-sm font-semibold text-brand-dark-blue">{formatDirection(direction)}</h3>
              {direction.route.length ? (
                <ol className="list-decimal space-y-2 pl-6 text-sm text-gray-700 marker:font-medium marker:text-brand-soft-blue">
                  {direction.route.map((name, index) => <li key={`${index}-${name}`} className="break-words pl-1">{name}</li>)}
                </ol>
              ) : <p className="text-sm text-gray-600">Bu yön için güzergâh bilgisi yayımlanmamış.</p>}
            </div>
          ))}
        </div>
      </section>

      <a href={line.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-4">
        Belediyenin yayımladığı {label} tarifesi
      </a>
      <DataSourceNotice sources={['eskisehirBusTimetables']} />
    </main>
  );
}
