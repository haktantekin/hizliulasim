import { Suspense } from 'react';
import Link from 'next/link';
import { ArrowLeftRight } from 'lucide-react';
import { stopLabel } from '@/components/bus/stop-overview';
import StopNearby from '@/components/bus/StopNearby';
import StopLines, { getStopDirections } from '@/components/bus/StopLines';
import type { Metadata } from 'next';
import { permanentRedirect, redirect } from 'next/navigation';
import { connection } from 'next/server';
import DurakDetayClient from '@/components/bus/DurakDetayClient';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import StructuredData from '@/components/seo/StructuredData';
import { stopPage } from '@/components/bus/iett-page-cache';
import { busPageGraph, siteUrl, stopCode, stopPath } from '@/components/bus/iett-page-data';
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
  const overview = data ? (await getStopDirections(data)).overview : undefined;
  const title = overview?.title ?? `İETT Durağı (${code})`;
  return { code, data, overview, title, canonical: siteUrl + path };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { overview, title, canonical } = await stopDetails(props);
  const description = overview?.description ?? `${title} için İETT durak kodu ve konum bilgisi.`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title: `${title} | Hızlı Ulaşım`, description, url: canonical, type: 'website' },
  };
}

function StopSummary({ overview, showLinks }: {
  overview: Awaited<ReturnType<typeof getStopDirections>>['overview'];
  showLinks: boolean;
}) {
  const { summary, previous, next, opposite, oppositeLines } = overview;
  return (
    <div className="mt-1 text-sm leading-5 text-gray-700">
      <p>{summary}</p>
      {showLinks && (previous || next) && (
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          {[previous, next].map((stop, index) => stop && (
            <Link key={index} prefetch={false} href={stop.href}
              className="min-h-11 min-w-0 font-semibold wrap-break-word text-brand-dark-blue hover:underline">
              <span className="block text-xs font-normal text-gray-600">{index ? 'Sonraki durak' : 'Önceki durak'}</span>
              {stopLabel(stop.name)}
            </Link>
          ))}
        </div>
      )}
      {showLinks && opposite && (
        <Link href={opposite.href} prefetch={false}
          className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 font-medium text-brand-dark-blue hover:bg-blue-100">
          <ArrowLeftRight aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 wrap-break-word">Karşı yön · {oppositeLines.join(', ')} ({opposite.code})</span>
        </Link>
      )}
    </div>
  );
}

export default async function DurakDetayPage(props: Props) {
  const { code, data, overview, title, canonical } = await stopDetails(props);
  return (
    <div className="container mx-auto px-4 py-8">
      {data && <StructuredData id="schema-iett-stop" data={busPageGraph(canonical, title, [
        { label: 'Otobüs Durakları', href: '/otobus-duraklari' },
        { label: data.stop.SDURAKADI },
      ], data.stop)} />}
      <DurakDetayClient key={code} durakKodu={code} initialData={data} heading={overview?.title}
        summary={data && overview && <StopSummary overview={overview} showLinks={data.lines.length > 1} />}>
        {data && <StopLines data={data} />}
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
