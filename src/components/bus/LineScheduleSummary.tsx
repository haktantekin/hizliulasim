import { useMemo } from 'react';
import { getIettDirectionLabel } from '@/lib/iett-route-variant-codes';
import type { IETTPlanlananSefer } from '@/types/iett';
import { iett19vPatterns } from './bus-route-variants';
import { departurePeriods, summarizeLineSchedules, type LineScheduleSummaryRow } from './line-schedule-summary';

function interval(minutes: number | null) {
  return minutes === null ? '—' : String(minutes).replace('.', ',') + ' dk';
}

function Comparison({ route, title }: { route: LineScheduleSummaryRow; title: string }) {
  const hasPeriods = route.rows.some(row => row.periods.some(value => value !== null));
  return (
    <div className="min-w-0">
      <table className="w-full text-center text-xs tabular-nums text-slate-700">
        <caption className="sr-only">{title} için günlere göre kalkışlar</caption>
        <thead className="bg-slate-50">
          <tr>
            <th scope="col" className="py-2 pl-1 text-left">Gün</th>
            <th scope="col">İlk</th>
            <th scope="col">Son</th>
            <th scope="col">Sefer</th>
            <th scope="col">Ort. aralık</th>
          </tr>
        </thead>
        <tbody>
          {route.rows.map(row => (
            <tr key={row.label} className="border-b border-slate-100">
              <th scope="row" className="py-2 pl-1 text-left font-medium">{row.label}</th>
              <td>{row.first}</td><td>{row.last}</td><td>{row.count}</td>
              <td className="font-semibold text-brand-dark-blue">{interval(row.average)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hasPeriods && (
        <details className="text-xs">
          <summary className="cursor-pointer py-3.5 font-semibold text-brand-dark-blue">Sabah, öğle ve akşam sefer aralıkları</summary>
          <table className="w-full text-center tabular-nums text-slate-700">
            <caption className="sr-only">{title} için saat dilimlerine göre ortalama kalkış aralığı</caption>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className="py-2 pl-1 text-left">Gün</th>
                {departurePeriods.map(period => (
                  <th scope="col" key={period.label}>{period.label}
                    <span className="block font-normal">{String(period.start).padStart(2, '0')}.00–{period.end}.00</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {route.rows.map(row => (
                <tr key={row.label} className="border-b border-slate-100">
                  <th scope="row" className="py-2 pl-1 text-left font-medium">{row.label}</th>
                  {row.periods.map((value, i) => <td key={i}>{interval(value)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

export default function LineScheduleSummary({ code, schedules }: {
  code: string; schedules: readonly IETTPlanlananSefer[];
}) {
  const routes = useMemo(() => summarizeLineSchedules(code, schedules), [code, schedules]);
  if (!routes.length) return null;
  const directions = ['D', 'G'].map(d => routes.filter(row => row.direction === d)).filter(rows => rows.length);
  const multiple = directions.some(rows => rows.length > 1);
  return (
    <section aria-labelledby="line-frequency" className="space-y-3">
      <div>
        <h3 id="line-frequency" className="scroll-mt-24 text-base font-semibold text-brand-dark-blue">{code} sefer sıklığı ve kalkış saatleri</h3>
        <p className="mt-1 text-sm text-slate-600">
          Saatler ilk duraktan planlanan kalkışları gösterir. Ara duraklardan geçiş saatleri değişebilir.
          {multiple && ' Güzergâhlar her yönde kalkış sayısına göre sıralanır.'}
        </p>
      </div>
      <div className={directions.length > 1 ? 'grid items-start gap-3 md:grid-cols-2' : ''}>
        {directions.map(rows => (
          <div key={rows[0].direction} className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
            {rows.map((route, index) => {
              const variant = iett19vPatterns.find(p => p.displayCode === code && p.id === route.pattern && p.direction === route.direction);
              const name = [getIettDirectionLabel(route.direction), variant?.title || route.destination,
                rows.length > 1 && (index + 1) + '. güzergâh'].filter(Boolean).join(' · ');
              if (index === 0) return (
                <div key={route.key}>
                  <h4 className="mb-2 wrap-break-word text-sm font-semibold text-brand-dark-blue">{name}</h4>
                  <Comparison route={route} title={name} />
                </div>
              );
              return (
                <details key={route.key} className="border-t border-slate-100">
                  <summary className="cursor-pointer wrap-break-word py-3 text-sm font-medium text-brand-dark-blue">{name}</summary>
                  <Comparison route={route} title={name} />
                </details>
              );
            })}
          </div>
        ))}
      </div>
      <p className="text-xs leading-5 text-slate-600">
        Ortalama aralık, aynı güzergâhta art arda planlanan kalkışlar arasındaki sürelerin ortalamasıdır.
        Gün veya saat diliminde üçten az kalkış varsa aralık hesaplanmaz (—). Özel günlerde tarife değişebilir.
      </p>
    </section>
  );
}
