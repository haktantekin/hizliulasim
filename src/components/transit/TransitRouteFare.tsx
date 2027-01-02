import type { TransitRouteFare as FareQuote } from '@/lib/transit/fare-contract';

const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const tariffDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });

interface TransitRouteFareProps {
  fare: FareQuote;
  summaryClassName?: string;
  showDetails?: boolean;
}

function formatFare(kurus: number | null, fallback: string) {
  return kurus === null ? fallback : money.format(kurus / 100);
}

export default function TransitRouteFare({ fare, summaryClassName = '', showDetails = true }: TransitRouteFareProps) {
  const effectiveAt = Date.parse(fare.effectiveDate);
  const missing = fare.rides.filter(ride => ride.fullKurus === null || ride.studentKurus === null);
  const known = fare.rides.filter(ride => ride.fullKurus !== null && ride.studentKurus !== null);

  return (
    <div className="grid gap-1.5">
      <div className={`rounded-lg border border-blue-100 bg-blue-50/60 px-2.5 py-1.5 text-brand-dark-blue ${summaryClassName}`}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <p className="text-xs font-medium">{fare.includesMinibus ? 'Yaklaşık yolculuk ücreti' : 'Yaklaşık İstanbulkart ücreti'}</p>
          {fare.tariff?.fallback && <p className="text-xs text-amber-900">Yedek tarife</p>}
          {fare.fullKurus === null && fare.studentKurus === null ? (
            <p className="text-xs font-semibold">Tarife eksik</p>
          ) : (
            <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
              <div className="inline-flex items-baseline gap-1">
                <dt>Tam</dt><dd className="font-bold tabular-nums">{formatFare(fare.fullKurus, 'Toplam hesaplanamadı')}</dd>
              </div>
              <div className="inline-flex items-baseline gap-1">
                <dt>Öğrenci</dt><dd className="font-bold tabular-nums">{formatFare(fare.studentKurus, 'Toplam hesaplanamadı')}</dd>
              </div>
            </dl>
          )}
        </div>
        {fare.includesMinibus && <p className="text-xs">Minibüs ayrı ödenir. Varsa minibüs tutarı her iki hesapta da tam ücrettir.</p>}
        {missing.length > 0 && <div className="mt-1 grid gap-0.5 text-xs">
          {known.length > 0 && <p>
            Sadece {known.map(r => r.lineCode).join(' + ')} için tam {formatFare(known.reduce((n, r) => n + (r.fullKurus ?? 0), 0), '–')},
            öğrenci {formatFare(known.reduce((n, r) => n + (r.studentKurus ?? 0), 0), '–')}.
          </p>}
          {missing.map((r, i) => <p key={i}>{r.lineCode} · {r.note || 'Ücret doğrulanamadı'}</p>)}
        </div>}
      </div>
      {showDetails && fare.rides.length > 0 && (
        <details className="rounded-lg border border-slate-200 bg-white">
          <summary className="cursor-pointer px-2.5 py-2 text-xs font-semibold text-brand-dark-blue focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-soft-blue">
            Ücret ayrıntıları
          </summary>
          <div className="border-t border-slate-100 px-2.5 text-xs text-slate-700">
            <ol className="divide-y divide-slate-100" aria-label="Biniş ücretleri">
              {fare.rides.map(({ lineCode, fullKurus, studentKurus, note }, index) => (
                <li key={`${index}-${lineCode}`} className="grid gap-1 py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <p className="font-semibold text-brand-dark-blue wrap-break-word">{lineCode}</p>
                    <dl className="flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                      <div className="inline-flex items-baseline gap-1"><dt>Tam</dt><dd className="font-medium">{formatFare(fullKurus, 'Hesaplanamadı')}</dd></div>
                      <div className="inline-flex items-baseline gap-1"><dt>Öğrenci</dt><dd className="font-medium">{formatFare(studentKurus, 'Hesaplanamadı')}</dd></div>
                    </dl>
                  </div>
                  {note && <p className="text-slate-600 wrap-break-word">{note}</p>}
                </li>
              ))}
            </ol>
            <p className="border-t border-slate-100 py-2 text-slate-600">
              Kişiselleştirilmiş kart ve varsa çıkış iadesi esas alınır. Öğrenci tutarı standart öğrenci tarifesine göredir.
              {Number.isFinite(effectiveAt) && <span className="block">Tarife başlangıcı <time dateTime={fare.effectiveDate}>{tariffDate.format(effectiveAt)}</time></span>}
              {fare.tariff && <a href={fare.tariff.sourceUrl} className="underline underline-offset-2">İBB tarifesi</a>}
            </p>
          </div>
        </details>
      )}
    </div>
  );
}
