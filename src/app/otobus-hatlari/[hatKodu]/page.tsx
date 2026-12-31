import RegionalPage,{regionMeta} from '@/components/bus/RegionalPage';
import { regions } from '@/lib/regional';
import type { Metadata } from 'next';
import { cache } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import { fetchPostBySlug } from '@/services/wordpress';
import Breadcrumb from '@/components/ui/Breadcrumb';
import BusRouteDetailClient from '@/components/bus/BusRouteDetailClient';
import PostComments from '@/components/blog/PostComments';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import StructuredData from '@/components/seo/StructuredData';
import { iettHospitalVariantCode } from '@/lib/iett-route-variant-codes';
import { hospitalRouteName } from '@/components/bus/bus-route-variants';
import { linePage } from '@/components/bus/iett-page-cache';
import { lineJourneys, mainStops } from '@/components/bus/line-journeys';
import { lineOverview } from '@/components/bus/line-overview';
import { lineSearchCopy } from '@/components/bus/line-search';
import LineOverview from '@/components/bus/LineOverview';
import { busPageGraph, officialLineGuide, siteUrl } from '@/components/bus/iett-page-data';
import { alternativeForLine } from '@/lib/istanbulLineAlternatives';

const DEFAULT_IMAGE = 'https://cms.hizliulasim.com/wp-content/uploads/2026/02/otobus-hatlari.jpeg';
type Props = { params: Promise<{ hatKodu: string }> };

const lineDetails = cache(async (hatKodu: string) => {
  const { code, data } = await linePage(hatKodu);
  const alternative = data ? undefined : alternativeForLine(code);
  const isHospitalVariant = code === iettHospitalVariantCode;
  const guide = data ? null : officialLineGuide(code);
  const routeName = isHospitalVariant ? hospitalRouteName : data?.line.SHATADI ?? guide?.route;
  const canonical = siteUrl + '/otobus-hatlari/' + encodeURIComponent(code.toLocaleLowerCase('tr-TR'));
  const overview = data && routeName?.trim() ? lineOverview(code, routeName, mainStops(code, data), data.schedules) : null;
  const search = alternative ? undefined : lineSearchCopy(code, data, overview?.rows, guide);
  const heading = search?.heading ?? (guide ? guide.route + (code === '34T' ? ' Metrobüs Hattı' : ' Otobüs Hattı')
    : overview?.heading ?? 'Otobüs Saatleri ve Durakları – İstanbul');
  const title = alternative
    ? `${code} Yerine Hangi Hat Kullanılır? ${alternative.route}`
    : `${code} ${heading}`;
  return { code, data, guide, alternative, heading, overview, search, isHospitalVariant, canonical, title };
});

export async function generateMetadata(props: Props): Promise<Metadata> {
  const slug=(await props.params).hatKodu;
  const city=regions.find(item=>item.slug===slug);
  if(city)return regionMeta(city);
  const { code, guide, alternative, overview, search, canonical, title } = await lineDetails(slug);
  const description = search?.description ?? alternative?.summary ?? (guide
    ? guide.minutes === null
      ? `${code} ${guide.route} için İETT hat bilgisi, tarife türü ve resmî sefer sorgulama bağlantısı.`
      : `${code} ${guide.route} hattının güzergâhı, İETT’nin belirttiği ${guide.minutes} dakikalık tek yön süresi ve resmî sefer bilgileri.`
    : overview?.description ?? `İETT ${code} hattının planlanan hareket saatleri, güzergâhı ve yönlere göre sıralı durakları.`);
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${title} | Hızlı Ulaşım`,
      description,
      url: canonical,
      type: 'website',
      siteName: 'Hızlı Ulaşım',
      locale: 'tr_TR',
      images: [{ url: DEFAULT_IMAGE, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | Hızlı Ulaşım`,
      description,
      images: [DEFAULT_IMAGE],
    },
  };
}

export default async function BusRouteDetailPage(props: Props) {
  // useSearchParams in the interactive tabs needs request-time rendering, including on direct visits.
  await connection();
  const slug=(await props.params).hatKodu;
  const city=regions.find(item=>item.slug===slug);
  if(city)return <RegionalPage city={city}/>;
  const { code, data, guide, alternative, heading, overview, isHospitalVariant, canonical, title } = await lineDetails(slug);
  const items = [
    { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
    { label: 'İstanbul', href: '/otobus-hatlari/istanbul' },
    { label: code },
  ];

  if (alternative) {
    return (
      <div className="container mx-auto px-4 py-6">
        <h1 className="mb-4 text-xl font-bold text-gray-900 md:text-2xl">{title}</h1>
        <Breadcrumb className="mb-4" items={items} />
        <article className="max-w-2xl space-y-3 rounded-xl border border-gray-200 bg-white p-5 text-gray-700">
          <p>{alternative.summary}</p>
          {alternative.steps.map(step => (
            <section key={step.href}>
              <h2 className="font-bold text-gray-900">
                <Link href={step.href} className="text-brand-soft-blue underline">{step.label}</Link>
              </h2>
              <p>{step.detail}</p>
            </section>
          ))}
          <h2 className="font-bold text-gray-900">Dönüşte hangi hattı kullanabilirim?</h2>
          <p>{alternative.back}</p>
          <p><Link className="text-brand-soft-blue underline" href="/yol-tarifi">Bulunduğum yerden yol tarifi al</Link></p>
          <a href={alternative.source} className="inline-block text-brand-soft-blue underline">
            İETT’nin {code} hattı hakkındaki duyurusu
          </a>
        </article>
        <DataSourceNotice sources={['iett']} />
      </div>
    );
  }

  if (guide) {
    return (
      <div className="container mx-auto px-4 py-6">
        <h1 className="mb-4 text-xl font-bold text-gray-900 md:text-2xl">{title}</h1>
        <Breadcrumb className="mb-4" items={items} />
        <section className="max-w-2xl space-y-3 rounded-xl border border-gray-200 bg-white p-5 text-gray-700">
          <h2 className="font-bold text-gray-900">{code} {guide.minutes === null ? 'hat ve tarife bilgisi' : 'güzergâhı ve sefer süresi'}</h2>
          {code === '11ÜS' && <p>
            <Link className="underline" href="/ulasim-rehberi/ilceler/uskudar">Üsküdar’a</Link> gitmek için Sultanbeyli
            kalkışlarını, <Link className="underline" href="/ulasim-rehberi/ilceler/sultanbeyli">Sultanbeyli’ye</Link> gitmek
            için Üsküdar kalkışlarını seçin.
          </p>}
          <p>{guide.note}</p>
          {guide.minutes !== null && <p>İETT tek yön için {guide.minutes} dakika belirtiyor. Yolculuk süresi trafiğe göre değişebilir.</p>}
          <p>Bu hattın saatleri şu anda Hızlı Ulaşım’da bulunmuyor.</p>
          <a href={guide.url} className="inline-block font-semibold text-brand-soft-blue underline">
            İETT’de {code} saatlerini ve duraklarını gör
          </a>
        </section>
        <DataSourceNotice sources={['iett']} />
      </div>
    );
  }

  const [wpPost, journeys] = await Promise.all([
    fetchPostBySlug(code.toLocaleLowerCase('tr-TR')).catch(() => null),
    data ? lineJourneys(code, data) : [],
  ]);
  return (
    <div className="container mx-auto px-4 py-6">
      {data && <StructuredData id="schema-iett-line" data={busPageGraph(canonical, title, items)} />}
      <div className="mb-3">
        <h1 className="flex items-start gap-3 text-xl font-bold text-gray-900 md:text-2xl">
          <span className="shrink-0 rounded-lg bg-brand-soft-blue px-3 py-1 text-lg text-white">{code}</span>
          {' '}<span className="min-w-0 wrap-break-word">{heading}</span>
        </h1>
      </div>
      <Breadcrumb className="mb-3" items={items} />
      {overview && <LineOverview rows={overview.rows} journeys={journeys} />}
      <BusRouteDetailClient hatKodu={code} initialData={data} journeys={journeys} wpContent={wpPost?.content || null} />
      <DataSourceNotice
        sources={isHospitalVariant ? ['iett', 'ibbOpenData', 'ibbOpenDataLicense'] : ['iett', 'ibbOpenData', 'iettLive', 'ibbOpenDataLicense']}
        note={isHospitalVariant ? 'Hat, durak ve planlanan sefer verileri İBB Açık Veri Lisansı kapsamında ilgili resmî kaynaklardan sağlanır.'
          : 'Hat, durak ve sefer verileri ile canlı araç konumları İBB Açık Veri Lisansı kapsamında ilgili resmî kaynaklardan sağlanır. Anlık koşullara göre değişebilir.'}
      />
      {wpPost && <PostComments postId={wpPost.id} />}
    </div>
  );
}
