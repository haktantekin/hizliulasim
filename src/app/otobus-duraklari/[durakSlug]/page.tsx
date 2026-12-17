import { Suspense } from 'react';
import Link from 'next/link';
import { stopLineKey } from '@/components/bus/stop-line-info';
import { buildIettLineContextHref, getIettDirectionLabel } from '@/lib/iett-route-variant-codes';
import StopNearby from '@/components/bus/StopNearby';
import StopLines from '@/components/bus/StopLines';
import type { Metadata } from 'next';
import { permanentRedirect, redirect } from 'next/navigation';
import { connection } from 'next/server';
import DurakDetayClient from '@/components/bus/DurakDetayClient';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import StructuredData from '@/components/seo/StructuredData';
import { stopPage } from '@/components/bus/iett-page-cache';
import { busPageGraph, siteUrl, stopCode, stopPath, type StopPageData } from '@/components/bus/iett-page-data';
import { BROKEN_DURAK_SLUGS } from '@/broken-redirects';
import { legacyStopName, legacyStopSearchPath } from '@/lib/busDirectory';
import { IettStaticSourceError } from '@/lib/iett-static/source';
import { getLegacyStopDestination } from '@/services/bus-directory';

type Props = { params: Promise<{ durakSlug: string }> };

async function stopDetails({ params }: Props) {
  const { durakSlug } = await params;
  const numericCode = stopCode(durakSlug);
  const legacyName = legacyStopName(durakSlug);
  if (legacyName) {
    await connection();
    const destination = await getLegacyStopDestination(legacyName, numericCode).catch((error: unknown) => {
      if (!(error instanceof IettStaticSourceError)) throw error;
      redirect(legacyStopSearchPath(legacyName));
    });
    // The same name can gain another platform after a new catalogue is published.
    if (destination) redirect(destination);
  }
  if (!numericCode && BROKEN_DURAK_SLUGS.has(durakSlug)) permanentRedirect('/otobus-hatlari');
  const { code, data } = await stopPage(durakSlug);
  const stop = data?.stop;
  const path = '/otobus-duraklari/' + durakSlug;
  if (stop && path !== stopPath(stop)) permanentRedirect(stopPath(stop));
  const name = data ? data.name + ' Durağı' : 'İETT Durağı';
  const title = `${name} (${code})${stop?.ILCEADI ? ' – ' + stop.ILCEADI : ''}`;
  return { code, data, title, canonical: siteUrl + path };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { data, title, canonical } = await stopDetails(props);
  const lines = [...new Set(data?.lines.map(line => line.hatKodu))];
  const sample = lines.length ? ` ${lines.slice(0, 5).join(', ')}${lines.length > 5 ? ' ve diğer hatlar' : ''}.` : '';
  const description = lines.length
    ? `${title} için İETT otobüs hatları, yönleri ve durak konumu.${sample}`
    : `${title} için İETT durak kodu ve konum bilgisi.`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title: `${title} | Hızlı Ulaşım`, description, url: canonical, type: 'website' },
  };
}

// Render links from the verified stop alone. Mounting a second interactive list
// here would also run the route variant lookup during client-side navigation.
function StopLineLinks({ data }: { data: StopPageData }) {
  const lines = new Map(data.lines.map(line => [stopLineKey(line), line]));
  if (!lines.size) return null;

  return (
    <div id="durak-hatlari" className="mb-6 scroll-mt-32" aria-busy="true">
      <h2 className="mb-2 text-base font-semibold text-brand-dark-blue">{data.name} Durağı · Otobüs hatları</h2>
      <div className={'grid items-start gap-3 ' + (lines.size > 1 ? 'md:grid-cols-2 xl:grid-cols-3' : '')}>
        {Array.from(lines, ([key, line]) => (
          <div key={key} className="min-w-0 rounded-2xl border border-slate-200 bg-white only:min-h-60">
            <Link href={buildIettLineContextHref(line.hatKodu)} prefetch={false}
              className="flex min-h-20 items-center gap-3 rounded-2xl p-4 hover:bg-slate-50">
              <span className="shrink-0 rounded-lg bg-brand-orange/10 px-3 py-2 text-sm font-bold text-brand-orange">{line.hatKodu}</span>
              <span className="min-w-0 wrap-break-word">
                <span className="block text-sm font-bold text-brand-dark-blue">{line.hatAdi}</span>
                <span className="block text-xs leading-5 text-slate-600">{getIettDirectionLabel(line.yon)} · {line.sirano}. durak</span>
              </span>
            </Link>
            <div className="flex min-h-11 items-center border-t border-slate-100 px-4" aria-hidden="true">
              <span className="h-3 w-2/3 rounded bg-slate-100 motion-safe:animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default async function DurakDetayPage(props: Props) {
  const { code, data, title, canonical } = await stopDetails(props);
  return (
    <div className="container mx-auto px-4 py-8">
      {data && <StructuredData id="schema-iett-stop" data={busPageGraph(canonical, title, [
        { label: 'Otobüs Durakları', href: '/otobus-duraklari' },
        { label: data.stop.SDURAKADI },
      ], data.stop)} />}
      <DurakDetayClient key={code} durakKodu={code} initialData={data}>
        {data && (
          <Suspense fallback={<StopLineLinks data={data} />}>
            <StopLines data={data} />
          </Suspense>
        )}
      </DurakDetayClient>
      {data && (
        <Suspense fallback={(
          <div role="status" className="mb-6 min-h-60 rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
            Durağın çevresindeki ulaşım bilgileri yükleniyor…
          </div>
        )}>
          <StopNearby stop={data.stop} />
        </Suspense>
      )}
      <DataSourceNotice
        sources={['iett', 'ibbOpenData', 'metroIstanbul']}
        note="Hat yönlerini ve komşu durakları İETT güzergâh sırasından belirliyoruz. Yakındaki durak, istasyon ve rehberleri konumlarına göre sıralıyoruz."
      />
    </div>
  );
}
