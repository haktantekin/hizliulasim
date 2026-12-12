'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeftRight, ArrowRight, ChevronDown, Clock3 } from 'lucide-react';
import { parseIettFreshnessHeaders } from '@/lib/iett-static/presentation';
import { buildIettLineContextHref, getIettDirectionLabel, iettHospitalVariantParentCode } from '@/lib/iett-route-variant-codes';
import { describeStopLine, summarizeLine, type DirectedPattern, type PassingLine, type StopLineInfo } from './stop-line-info';

type Props = {
  line: PassingLine;
  stopCode: string;
  initial?: StopLineInfo;
  version?: string | null;
  patterns: readonly DirectedPattern[];
};

async function fetchLineInfo({ line, stopCode, version, patterns }: Props) {
  const code = line.patternId ? iettHospitalVariantParentCode : line.hatKodu;
  const query = '?hatKodu=' + encodeURIComponent(code);
  const [stops, times] = await Promise.all([
    fetch('/api/iett/durak-detay' + query), fetch('/api/iett/sefer-saatleri' + query),
  ]);
  if (!version || !stops.ok || !times.ok || [stops, times].some(r => parseIettFreshnessHeaders(r.headers)?.version !== version)) return;
  const summary = summarizeLine(code, await stops.json(), await times.json());
  return describeStopLine(stopCode, line, summary, patterns);
}

function DirectionDetails({ info }: { info: StopLineInfo }) {
  const { previous, next, opposite, departures } = info;
  return (
    <div className="border-t border-slate-100 px-4 pb-3">
      {(previous || next) && (
        <div className="grid grid-cols-2 gap-3 py-3 text-xs">
          {[previous, next].map((stop, i) => (
            <div key={i} className={i ? 'border-l border-slate-200 pl-3' : ''}>
              <span className="block text-slate-500">{i ? 'Sonraki durak' : 'Önceki durak'}</span>
              {stop ? (
                <Link className="inline-block max-w-full py-1 text-sm font-semibold wrap-break-word text-brand-dark-blue underline decoration-blue-200 underline-offset-4 hover:decoration-current"
                  prefetch={false} href={stop.href}>{stop.name}</Link>
              ) : <span className="block py-1 font-medium text-slate-600">{i ? (info.atEnd ? 'Son durak' : 'Bilgi yok') : 'İlk durak'}</span>}
            </div>
          ))}
        </div>
      )}
      {opposite && (
        <Link prefetch={false} href={opposite.href}
          className="flex min-h-11 items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm font-medium text-brand-dark-blue hover:bg-blue-100">
          <ArrowLeftRight aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 wrap-break-word">Karşı yön · {opposite.terminal} ({opposite.code})</span>
        </Link>
      )}
      {departures.length > 0 && (
        <details className="group/hours mt-2 text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold text-brand-dark-blue [&::-webkit-details-marker]:hidden">
            <Clock3 className="size-4 shrink-0" aria-hidden="true" />İlk ve son kalkışlar
            <ChevronDown aria-hidden="true" className="ml-auto size-4 shrink-0 group-open/hours:rotate-180" />
          </summary>
          <p className="mb-2 text-xs leading-5 text-slate-600">
            {info.atEnd
              ? 'Bu durakta yolculuk biter. Saatler, bu yöne gelen araçların ilk duraktan planlanan kalkışlarıdır.'
              : 'Bu yönde ilk duraktan planlanan kalkışlar gösterilir. Ara duraklardan geçiş saatleri farklıdır.'}
          </p>
          <table className="w-full text-left text-xs tabular-nums text-slate-700">
            <caption className="sr-only">{info.terminal} yönünde hat kalkışları</caption>
            <thead><tr className="bg-slate-50"><th scope="col" className="p-2">Gün</th><th scope="col">İlk</th><th scope="col">Son</th></tr></thead>
            <tbody>
              {departures.map(row => <tr key={row.day} className="border-b border-slate-100">
                <th scope="row" className="p-2 font-medium">{row.day}</th><td>{row.first}</td><td>{row.last}</td>
              </tr>)}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

export default function StopLineCard(props: Props) {
  const { line, stopCode, initial } = props;
  const router = useRouter();
  const [loaded, setLoaded] = useState<StopLineInfo>();
  const [state, setState] = useState<'ready' | 'pending' | 'failed'>('ready');
  const info = initial ?? loaded;
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white">
      <Link href={buildIettLineContextHref(line.hatKodu)} prefetch={false}
        onNavigate={event => {
          event.preventDefault();
          router.push(buildIettLineContextHref(line.hatKodu, {
            direction: line.yon, stopCode, patternId: line.patternId,
          }));
        }}
        className="group flex min-h-20 items-center gap-3 rounded-2xl p-4 hover:bg-slate-50">
        <span className="shrink-0 rounded-lg bg-brand-orange/10 px-3 py-2 text-sm font-bold text-brand-orange">{line.hatKodu}</span>
        <span className="min-w-0 wrap-break-word">
          <span className="block text-sm font-bold text-brand-dark-blue">{info ? info.terminal + (info.atEnd ? ' · Son durak' : ' yönü') : line.hatAdi}</span>
          <span className="block text-xs leading-5 text-slate-600">{info ? line.hatAdi : getIettDirectionLabel(line.yon)} · {line.sirano}. durak</span>
        </span>
        <ArrowRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-slate-500 group-hover:text-brand-soft-blue" />
      </Link>
      {info ? <DirectionDetails info={info} /> : (
        <div className="border-t border-slate-100 px-4">
          {state === 'failed' && <p role="status" className="pt-2 text-xs text-slate-600">Ayrıntılar alınamadı. Hat sayfasını açabilirsiniz.</p>}
          <button type="button" className="min-h-11 text-sm font-medium text-brand-dark-blue hover:underline disabled:opacity-70"
            disabled={state === 'pending'} onClick={async () => {
              setState('pending');
              const result = await fetchLineInfo(props).catch(() => undefined);
              setLoaded(result);
              setState(result ? 'ready' : 'failed');
            }}>
            {state === 'pending' ? 'Yükleniyor…' : state === 'failed' ? 'Tekrar dene' : 'Yön ve kalkış bilgilerini göster'}
          </button>
        </div>
      )}
    </div>
  );
}
