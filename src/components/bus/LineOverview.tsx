import Link from 'next/link';
import type { LineJourney } from './line-journeys';
import type { LineOverviewRow } from './line-overview';

const link = 'underline decoration-blue-200 underline-offset-4 hover:decoration-current';

function Stop({ name, href }: LineOverviewRow['origin']) {
  return href ? <Link className={link} href={href} prefetch={false}>{name}</Link> : <span>{name}</span>;
}

export default function LineOverview({ rows, journeys }: { rows: LineOverviewRow[]; journeys: LineJourney[] }) {
  if (!rows.length) return null;
  return (
    <section aria-label="Ana güzergâh ve planlanan kalkışlar"
      className="mb-4 grid gap-2 text-sm text-brand-dark-blue md:grid-cols-2">
      {rows.map(({ direction, kind, count, origin, destination, ring, departure }) => {
        const transfers = journeys.find(route => route.direction === direction)?.transfers;
        const station = transfers?.slice().sort((a, b) => a.meters - b.meters)[0];
        return (
          <div key={direction} className="min-w-0 space-y-1.5 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2.5 wrap-break-word">
            <div className="flex items-center justify-between gap-2 text-xs">
              <strong>{kind} · {count} durak</strong>
              {ring && <span>İlk iki durak</span>}
            </div>
            <p className="font-semibold"><Stop {...origin} /> → <Stop {...destination} /></p>
            {departure && (
              <p className="text-xs leading-5 text-slate-700 tabular-nums">
                {departure.label} tarifesi · <span className="inline-block">{departure.first}</span>
                {departure.first !== departure.last && <> – <span className="inline-block">{departure.last}</span></>}
              </p>
            )}
            {station && (
              <p className="text-xs leading-5 text-slate-600">
                <Link href={station.stopHref} className={link} prefetch={false}
                  aria-label={station.stopOrder + '. durak, ' + station.stopName}>{station.stopOrder}. durak</Link>
                {' · '}<Link href={station.href} className={link} prefetch={false}>{station.badge} {station.label}</Link>
                {' · '}{station.meters < 10 ? '10 m’den az' : station.meters + ' m'} kuş uçuşu
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
