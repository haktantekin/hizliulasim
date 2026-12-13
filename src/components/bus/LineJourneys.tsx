import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Bus, MapPin, TrainFront } from 'lucide-react';
import { buildIettLineContextHref, getIettDirectionLabel } from '@/lib/iett-route-variant-codes';
import type { LineJourney } from './line-journeys';
import type { LineConnection } from './line-connections';

function Alternatives({ route }: { route: LineJourney }) {
  const router = useRouter();
  const { alternatives, stops } = route;
  const [start, setStart] = useState(alternatives[0].from);
  const [end, setEnd] = useState(alternatives[0].to);
  const choices = alternatives.filter(row => row.from <= start && row.to >= end);
  const matches = Array.from(new Map(choices.map(row => [row.code + '/' + row.direction, row])).values());
  const selectStyle = 'mt-1 block min-h-11 w-full min-w-0 truncate rounded-lg border border-gray-200 bg-white px-2 text-sm font-medium text-gray-900 focus:border-brand-soft-blue';
  return (
    <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-4">
      <h4 className="mb-3 text-sm font-semibold text-brand-dark-blue">
        {getIettDirectionLabel(route.direction)} · {route.terminal} yönü
      </h4>
      <div className="grid gap-2 text-xs text-slate-600">
        <label className="min-w-0">Biniş durağı
          <select className={selectStyle} value={start} onChange={event => {
            const from = Number(event.target.value);
            setStart(from);
            if (from >= end) setEnd(from + 1);
          }}>
            {stops.slice(0, -1).map((stop, i) => (
              <option key={i} value={i}>{i + 1}. {stop.name} ({stop.id})</option>
            ))}
          </select>
        </label>
        <label className="min-w-0">İniş durağı
          <select className={selectStyle} value={end} onChange={event => setEnd(Number(event.target.value))}>
            {stops.map((stop, i) => i > start && (
              <option key={i} value={i}>{i + 1}. {stop.name} ({stop.id})</option>
            ))}
          </select>
        </label>
      </div>
      <div aria-live="polite" className="mt-3 space-y-2">
        <p className="wrap-break-word text-sm leading-5 text-gray-700">
          {stops[start].name} → {stops[end].name}
          <strong className="mt-1 block text-brand-dark-blue">{end - start} durak sonra inin</strong>
        </p>
        {matches.length ? (
          <ul className="divide-y divide-blue-100 rounded-lg bg-blue-50/60">
            {matches.map(({ code, terminal, direction }) => (
              <li key={code + direction}>
                <Link prefetch={false} href={buildIettLineContextHref(code)}
                  onNavigate={event => {
                    event.preventDefault();
                    router.push(buildIettLineContextHref(code, { direction, stopCode: stops[start].id }));
                  }}
                  className="flex min-h-12 items-center gap-2 rounded-lg px-3 py-2 text-sm text-brand-dark-blue hover:bg-blue-100">
                  <span className="rounded-md bg-brand-soft-blue px-2 py-1 font-bold text-white">{code}</span>
                  <span className="min-w-0 wrap-break-word">{terminal} yönü</span>
                  <ArrowRight aria-hidden="true" className="ml-auto size-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600">Bu aralıktaki tüm durakları aynı sırayla geçen başka bir hat doğrulanamadı.</p>
        )}
      </div>
    </div>
  );
}

const linkStyle = 'font-medium text-brand-dark-blue underline decoration-blue-200 underline-offset-4 hover:decoration-current';

function NearbyList({ rows }: { rows: LineConnection[] }) {
  const links = rows.map(row => (
    <li key={row.href + '/' + row.label} className="border-t border-slate-100 py-3 text-sm">
      {row.badge && <span className="mr-2 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-xs font-semibold text-brand-dark-blue">{row.badge}</span>}
      <Link href={row.href} prefetch={false} className={linkStyle}>{row.label}</Link>
      <div className="mt-1 text-xs leading-5 text-slate-600">
        İniş · <Link href={row.stopHref} prefetch={false} className={linkStyle}>{row.stopOrder}. {row.stopName}</Link>
        {' · '}{row.meters < 10 ? '10 m’den az' : row.meters + ' m'}
      </div>
    </li>
  ));
  return (
    <>
      <ul>{links.slice(0, 3)}</ul>
      {links.length > 3 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-3 font-semibold text-brand-dark-blue">{links.length - 3} bağlantı daha göster</summary>
          <ul>{links.slice(3)}</ul>
        </details>
      )}
    </>
  );
}

export default function LineJourneys({ code, routes }: { code: string; routes: LineJourney[] }) {
  const shared = routes.filter(r => r.alternatives.length);
  const nearby = routes.filter(r => r.transfers.length || r.places.length);
  const columns = 'grid items-start gap-3 md:grid-cols-2';
  return (
    <>
      {shared.length > 0 && (
        <section aria-labelledby="line-alternatives" className="space-y-3">
          <h3 id="line-alternatives" className="flex scroll-mt-24 items-center gap-2 text-base font-semibold text-brand-dark-blue">
            <Bus aria-hidden="true" className="size-5 shrink-0" />{code} alternatif otobüs hatları
          </h3>
          <p className="text-sm text-slate-600">
            İki durak seçin. Aradaki tüm durakları aynı sırayla geçen hatları görebilirsiniz.
            Başlangıçta en uzun ortak bölüm seçilidir.
          </p>
          <div className={shared.length > 1 ? columns : ''}>
            {shared.map(route => <Alternatives key={route.direction} route={route} />)}
          </div>
          <p className="text-xs leading-5 text-slate-600">
            Karşılaştırma ana güzergâhlara dayanır. Bazı seferler farklı duraklara uğrayabilir.
            Binmeden önce aracın yön tabelasını ve sefer saatini kontrol edin.
          </p>
        </section>
      )}
      {nearby.length > 0 && (
        <section aria-labelledby="line-nearby" className="space-y-3">
          <h3 id="line-nearby" className="scroll-mt-24 text-base font-semibold text-brand-dark-blue">{code} duraklarına yakın istasyonlar ve yerler</h3>
          <p className="text-sm text-slate-600">
            Duraklara en fazla 800 metre uzaklıktaki istasyon ve yerlerden örnekler seçtik. Her biri için ana güzergâhtaki en yakın iniş durağını gösteriyoruz. Mesafeler kuş uçuşudur.
            Yürüyüş yolu ve istasyon girişleri farklı olabilir.
          </p>
          <div className={nearby.length > 1 ? columns : ''}>
            {nearby.map(route => (
              <div className="min-w-0 space-y-3 rounded-xl border border-gray-200 bg-white p-4" key={route.direction}>
                <h4 className="text-sm font-semibold text-brand-dark-blue">{getIettDirectionLabel(route.direction)} · {route.terminal} yönü</h4>
                {route.transfers.length > 0 && (
                  <div>
                    <h5 className="mb-1 flex items-center gap-2 text-sm font-medium text-gray-700"><TrainFront aria-hidden="true" className="size-4" />Raylı sisteme aktarma</h5>
                    <NearbyList rows={route.transfers} />
                  </div>
                )}
                {route.places.length > 0 && (
                  <div>
                    <h5 className="mb-1 flex items-center gap-2 text-sm font-medium text-gray-700"><MapPin aria-hidden="true" className="size-4" />Yakındaki yerler</h5>
                    <NearbyList rows={route.places} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
