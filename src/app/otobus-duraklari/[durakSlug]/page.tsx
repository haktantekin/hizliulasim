import StopNearby from '@/components/bus/StopNearby';
import StopLines from '@/components/bus/StopLines';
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

export default async function DurakDetayPage(props: Props) {
  const { code, data, title, canonical } = await stopDetails(props);
  return (
    <div className="container mx-auto px-4 py-8">
      {data && <StructuredData id="schema-iett-stop" data={busPageGraph(canonical, title, [
        { label: 'Otobüs Durakları', href: '/otobus-duraklari' },
        { label: data.stop.SDURAKADI },
      ], data.stop)} />}
      <DurakDetayClient key={code} durakKodu={code} initialData={data}>
        {data && <StopLines data={data} />}
      </DurakDetayClient>
      {data && <StopNearby stop={data.stop} />}
      <DataSourceNotice
        sources={['iett', 'ibbOpenData', 'metroIstanbul']}
        note="Hat yönlerini ve komşu durakları İETT güzergâh sırasından belirliyoruz. Yakındaki durak, istasyon ve rehberleri konumlarına göre sıralıyoruz."
      />
    </div>
  );
}
