import RegionalPage,{regionMeta} from '@/components/bus/RegionalPage';
import { regions } from '@/lib/regional';
import type { Metadata } from 'next';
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
import { lineJourneys } from '@/components/bus/line-journeys';
import { busPageGraph, siteUrl } from '@/components/bus/iett-page-data';

const DEFAULT_IMAGE = 'https://cms.hizliulasim.com/wp-content/uploads/2026/02/otobus-hatlari.jpeg';
type Props = { params: Promise<{ hatKodu: string }> };

async function lineDetails({ params }: Props) {
  const { hatKodu } = await params;
  const { code, data } = await linePage(hatKodu);
  const isHospitalVariant = code === iettHospitalVariantCode;
  const routeName = isHospitalVariant ? hospitalRouteName : data?.line.SHATADI;
  const canonical = siteUrl + '/otobus-hatlari/' + encodeURIComponent(code.toLocaleLowerCase('tr-TR'));
  const title = `${code} Otobüs Saatleri ve Durakları – İstanbul`;
  return { code, data, isHospitalVariant, routeName, canonical, title };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const slug=(await props.params).hatKodu;
  const city=regions.find(item=>item.slug===slug);
  if(city)return regionMeta(city);
  const { code, routeName, canonical, title, isHospitalVariant } = await lineDetails(props);
  const description = `İETT ${code}${routeName ? ' ' + routeName : ''} hattının planlanan hareket saatleri, güzergâhı ve yönlere göre sıralı durakları.`
    + (isHospitalVariant ? '' : ' Canlı araç konumlarını da inceleyin.');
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
  const { code, data, routeName, isHospitalVariant, canonical, title } = await lineDetails(props);
  const [wpPost, journeys] = await Promise.all([
    fetchPostBySlug(code.toLocaleLowerCase('tr-TR')).catch(() => null),
    data ? lineJourneys(code, data) : [],
  ]);
  const items = [
    { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
    { label: 'İstanbul', href: '/otobus-hatlari/istanbul' },
    { label: code },
  ];

  return (
    <div className="container mx-auto px-4 py-6">
      {data && <StructuredData id="schema-iett-line" data={busPageGraph(canonical, title, items)} />}
      <div className="mb-6">
        <h1 className="mb-2 flex items-center gap-3 text-xl font-bold text-gray-900 md:text-2xl">
          <span className="rounded-lg bg-brand-soft-blue px-3 py-1 text-lg text-white">{code}</span>
          {' '}Otobüs Saatleri ve Durakları – İstanbul
        </h1>
        <p className="text-sm text-gray-600">{routeName || 'İETT güzergâh bilgileri ve planlanan sefer saatleri'}</p>
      </div>
      <Breadcrumb className="mb-4" items={items} />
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
