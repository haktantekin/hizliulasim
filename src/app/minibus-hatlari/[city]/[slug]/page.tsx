import CityMinibusPage, { cityMinibusMetadata } from '@/components/minibus/CityMinibusPage';
import {minibusProvince} from '@/services/cityMinibuses';
import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound } from 'next/navigation';

import StructuredData from '@/components/seo/StructuredData';
import MinibusDetailTabs from '@/components/minibus/MinibusDetailTabs';
import MinibusLineList from '@/components/minibus/MinibusLineList';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import {
  getSupportedMinibusCity,
  type MinibusCachedData,
  type MinibusLine,
} from '@/lib/minibusData';
import { minibusLineHeading } from '@/lib/minibusDetailHeadings';
import { ankaraMinibusDetail } from '@/lib/ankaraMinibus';
import { izmirMinibusUpdatedAt } from '@/lib/izmirMinibus';
import { DATA_SOURCES } from '@/lib/dataSources';
import { filterMinibusLinesForDistrict } from '@/lib/minibusDirectory';
import {
  fetchMinibusRoute,
  fetchMinibusFareTariff,
  fetchMinibusLineDetail,
  MINIBUS_DIRECTORY_VERIFIED_AT,
  MINIBUS_FARE_SOURCE_URL,
} from '@/services/minibus';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';

// Share the fresh line lookup within this request only, including metadata.
const resolveRoute = cache(fetchMinibusRoute);

function formatVerificationDate(value: string): string {
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Istanbul',
  }).format(new Date(value));
}

export const revalidate = 3600;
export const dynamicParams = true;

type PageProps = { params: Promise<{ city: string; slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { city: citySlug, slug } = await params;
  const province = minibusProvince(citySlug);
  if (province) return cityMinibusMetadata(province, slug);
  const city = getSupportedMinibusCity(citySlug);
  if (!city) return { title: 'Minibüs Hattı Bulunamadı', robots: { index: false, follow: false } };

  let resolved;
  try {
    resolved = await resolveRoute(city.slug, slug);
  } catch {
    return {
      title: `${city.name} Minibüs Hattı`,
      description: 'Güncel minibüs hattı bilgisi resmî kaynaktan geçici olarak alınamıyor.',
      robots: { index: false, follow: true },
    };
  }
  if (resolved.route.kind === 'district') {
    const { district } = resolved.route;
    const title = `${district.name} Minibüs Hatları`;
    const description = `${district.cityName} ${district.name} ilçesinden geçen minibüs hatları ve güzergâhları.`;
    const canonical = `${SITE_URL}/minibus-hatlari/${district.citySlug}/${district.slug}`;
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
      },
    };
  }
  if (resolved.route.kind !== 'line') {
    return { title: 'Minibüs Hattı Bulunamadı', robots: { index: false, follow: false } };
  }

  const title = minibusLineHeading(resolved.route.line, city.slug);
  const description = city.slug === 'ankara'
    ? `Ankara ${resolved.route.line.name} minibüs güzergâhı, haritası, geçtiği ilçeler ve şehir içi ücret tarifesi.`
    : `${city.name} ${resolved.route.line.vehicleTypeLabel.toLocaleLowerCase('tr-TR')} hattı ${resolved.route.line.code}: ${resolved.route.line.name}.`;
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/minibus-hatlari/${city.slug}/${resolved.route.line.slug}` },
    openGraph: {
      title: `${title} | Hızlı Ulaşım`,
      description,
      url: `${SITE_URL}/minibus-hatlari/${city.slug}/${resolved.route.line.slug}`,
      type: 'article',
      siteName: 'Hızlı Ulaşım',
      locale: 'tr_TR',
    },
  };
}

export default async function MinibusLineDetailPage({ params }: PageProps) {
  const { city: citySlug, slug } = await params;
  const province = minibusProvince(citySlug);
  if (province) return <CityMinibusPage city={province} slug={slug} />;
  const city = getSupportedMinibusCity(citySlug);
  if (!city) notFound();

  let resolved;
  try {
    resolved = await resolveRoute(city.slug, slug);
  } catch (error) {
    console.error(`${city.name} minibüs hattı çözümleme hatası:`, error);
    return (
      <div className="container mx-auto px-4 py-8">
        <h1 className="text-xl font-bold text-brand-soft-blue">{city.name} Minibüs Hattı</h1>
        <Breadcrumb
          className="my-5"
          items={[
            { label: 'Minibüs Hatları', href: '/minibus-hatlari' },
            { label: city.name, href: `/minibus-hatlari/${city.slug}` },
            { label: 'Veri alınamadı' },
          ]}
        />
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
          Hat kaydı resmî kaynaktan doğrulanamadı. Bu durum hattın bulunmadığı anlamına gelmez; lütfen daha sonra yeniden deneyin.
        </div>
      </div>
    );
  }
  if (resolved.route.kind === 'not-found') notFound();

  if (resolved.route.kind === 'district') {
    const district = resolved.route.district;
    const districtLines = resolved.lines
      ? filterMinibusLinesForDistrict(resolved.lines, district)
      : null;
    const canonical = `${SITE_URL}/minibus-hatlari/${district.citySlug}/${district.slug}`;

    return (
      <div className="container mx-auto px-4 py-8">
        <StructuredData
          id={`schema-minibus-district-${district.citySlug}-${district.slug}`}
          data={{
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: `${district.name} Minibüs Hatları`,
            url: canonical,
            isPartOf: {
              '@type': 'CollectionPage',
              name: `${district.cityName} Minibüs Hatları`,
              url: `${SITE_URL}/minibus-hatlari/${district.citySlug}`,
            },
            ...(districtLines ? {
              mainEntity: {
                '@type': 'ItemList',
                numberOfItems: districtLines.length,
                itemListElement: districtLines.map((line, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  name: line.code ? `${line.code} - ${line.name}` : line.name,
                  url: `${SITE_URL}/minibus-hatlari/${district.citySlug}/${line.slug}`,
                })),
              },
            } : {}),
          }}
        />

        <h1 className="text-xl font-bold text-brand-soft-blue">{district.name} Minibüs Hatları</h1>
        <p className="mt-1 text-sm font-light text-gray-500">
          {district.cityName} {district.name} ilçesinden geçen minibüs hatları ve güzergâhları.
        </p>

        <Breadcrumb
          className="my-5"
          items={[
            { label: 'Minibüs Hatları', href: '/minibus-hatlari' },
            { label: district.cityName, href: `/minibus-hatlari/${district.citySlug}` },
            { label: district.name },
          ]}
        />

        {districtLines ? (
          <MinibusLineList
            citySlug={district.citySlug}
            lines={districtLines}
            emptyMessage="Bu ilçe için doğrulanmış minibüs hattı bulunamadı."
          />
        ) : (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
            Bu ilçenin hat listesi resmî kaynaktan geçici olarak alınamıyor. İlçe bağlantısı doğrulanmış snapshot ile açık tutuluyor.
          </div>
        )}

        {city.slug === 'izmir' ? (
          <DataSourceNotice
            sources={['izmirMinibus']}
            note={`İlçe ve hat bilgileri İzmir Büyükşehir Belediyesinden alınmıştır. Son aktarım ${formatVerificationDate(izmirMinibusUpdatedAt)}.`}
          />
        ) : city.slug === 'ankara' ? (
          <DataSourceNotice
            sources={['dolmusla', 'geoBoundaries', 'openStreetMap']}
            note="İlçe eşleştirmeleri topluluk haritasındaki güzergâhlara dayanır. İlçeden geçen her araç her noktada yolcu almayabilir."
          />
        ) : (
          <DataSourceNotice
            sources={['ibbMinibus', 'ibbCityMap']}
            note={`Hat verileri ve ilçe sınırları İBB kaynaklarından sağlanır. Son geometri doğrulaması: ${formatVerificationDate(MINIBUS_DIRECTORY_VERIFIED_AT)}.`}
          />
        )}
      </div>
    );
  }

  const line = resolved.route.line;
  const ankara = city.slug === 'ankara' ? ankaraMinibusDetail(line.slug) : null;
  if (city.slug === 'ankara' && !ankara) notFound();
  const izmir = city.slug === 'izmir'
    ? (await import('@/lib/izmirMinibusDetails')).getIzmirMinibusDetail(line.code)
    : null;
  if (city.slug === 'izmir' && !izmir) notFound();
  const heading = minibusLineHeading(line, city.slug);
  const canonical = `${SITE_URL}/minibus-hatlari/${city.slug}/${line.slug}`;

  return (
    <div className="container mx-auto px-4 py-8">
      <StructuredData
        id={`schema-minibus-line-${line.slug}`}
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: heading,
          url: canonical,
          isPartOf: {
            '@type': 'CollectionPage',
            name: `${city.name} Minibüs Hatları`,
            url: `${SITE_URL}/minibus-hatlari/${city.slug}`,
          },
        }}
      />

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-brand-soft-blue">
          {line.vehicleTypeLabel}
        </span>
      </div>
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">{heading}</h1>

      <Breadcrumb
        className="my-5"
        items={[
          { label: 'Minibüs Hatları', href: '/minibus-hatlari' },
          { label: city.name, href: `/minibus-hatlari/${city.slug}` },
          { label: line.code || line.name },
        ]}
      />

      {line.cachedData?.syncedAt && Number.isFinite(Date.parse(line.cachedData.syncedAt)) && (
        <p className="text-xs text-gray-600">Hat verisi eşitleme tarihi {formatVerificationDate(line.cachedData.syncedAt)}</p>
      )}
      {izmir ? (
        <>
          <p className="text-xs text-gray-600">Hat verisi eşitleme tarihi {formatVerificationDate(izmirMinibusUpdatedAt)}</p>
          <MinibusDetailTabs key={line.slug} lineName={line.name} izmir={izmir} />
        </>
      ) : ankara ? (
        <>
          <p className="text-xs text-gray-600">Harita verisinin alındığı tarih {formatVerificationDate(ankara.syncedAt)}</p>
          <MinibusDetailTabs
            lineName={line.name}
            ankara={ankara}
            fareSourceUrl={DATA_SOURCES.ankaraMinibusFare.url}
          />
        </>
      ) : <LineDetails line={line} />}

      {izmir ? (
        <DataSourceNotice
          sources={['izmirMinibus', 'openStreetMap']}
          note="Hat bilgileri İzmir Büyükşehir Belediyesinden alınmıştır. Belediye bu kaynakta sefer saatlerini yayımlamıyor."
        />
      ) : ankara ? (
        <DataSourceNotice
          sources={['dolmusla', 'ankaraMinibusFare', 'geoBoundaries', 'openStreetMap']}
          note="Güzergâh topluluk verisine, şehir içi ücret tarifesi Ankara Büyükşehir Belediye Meclisinin kararına dayanır."
        />
      ) : (
        <DataSourceNotice
          sources={['ibbMinibus', 'ibbMinibusFare']}
          note="Hat, güzergâh ve ücret bilgileri İBB'nin resmî ulaşım kaynaklarından sağlanır."
        />
      )}
    </div>
  );
}

// Only send public panel fields to the browser, never source errors or session data.
function panelData(data: MinibusCachedData | null) {
  if (!data) return null;
  const { details, outboundRoute, returnRoute, schedule, stops, stopsVerified } = data;
  return { details, outboundRoute, returnRoute, schedule, stops, stopsVerified };
}

async function LineDetails({ line }: { line: MinibusLine }) {
  const pending = line.cachedData ? undefined : fetchMinibusLineDetail(line).then(panelData);
  return (
    <MinibusDetailTabs
      key={line.slug}
      lineName={line.name}
      data={panelData(line.cachedData ?? null)}
      pending={pending}
      fareTariff={await fetchMinibusFareTariff(line.code)}
      fareSourceUrl={MINIBUS_FARE_SOURCE_URL}
      infoHtml={line.infoHtml ?? ''}
    />
  );
}
