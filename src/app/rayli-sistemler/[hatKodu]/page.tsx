import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import MetroHatDetailClient from '@/components/metro/MetroHatDetailClient';
import { getMetroLineCodes } from '@/services/metro';
import { buildMetroDetailHeadings, metroLinePath } from '@/lib/metroRoutes';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';

export const revalidate = 300;

export async function generateStaticParams() {
  try {
    const codes = await getMetroLineCodes();
    return codes.map(hatKodu => ({ hatKodu }));
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ hatKodu: string }>;
}): Promise<Metadata> {
  const { hatKodu } = await params;
  const code = hatKodu.toUpperCase();
  const canonical = `${SITE_URL}${metroLinePath(code)}`;
  const headings = buildMetroDetailHeadings(code);

  const title = headings?.title ?? `${code} Hattı - İstasyon, Sefer Saatleri ve Güzergah`;
  const description = headings
    ? `${headings.line} için ilk ve son sefer saatlerini, istasyonları, güzergâh haritasını ve hat duyurularını inceleyin.`
    : `İstanbul ${code} raylı sistem hattı: istasyonlar, sefer saatleri, canlı hizmet durumu ve duyurular.`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${headings?.title ?? `${code} Hattı`} | Hızlı Ulaşım`,
      description,
      url: canonical,
      type: 'article',
      siteName: 'Hızlı Ulaşım',
      locale: 'tr_TR',
    },
  };
}

export default async function MetroHatDetailPage({
  params,
}: {
  params: Promise<{ hatKodu: string }>;
}) {
  const { hatKodu } = await params;
  const code = hatKodu.toUpperCase();
  const headings = buildMetroDetailHeadings(code);

  return (
    <div className="container mx-auto px-4 py-6">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <span className="bg-brand-soft-blue text-white text-lg font-bold px-3 py-1 rounded-lg">
            {code}
          </span>
          <h1 className="text-xl md:text-2xl font-bold text-gray-900">
            {headings?.line ?? `${code} Hattı`}
          </h1>
        </div>
        <p className="text-sm text-gray-500">
          Raylı sistem hattı: istasyonlar, sefer saatleri ve canlı hizmet durumu
        </p>
      </div>

      <Breadcrumb
        className="mb-4"
        items={[
          { label: 'Raylı Sistemler', href: '/rayli-sistemler' },
          { label: code },
        ]}
      />

      <MetroHatDetailClient hatKodu={code} />

      <DataSourceNotice
        sources={['metroIstanbul', 'metroEquipment', 'ibbOpenDataLicense']}
        note="Hat, istasyon, sefer ve hizmet durumu bilgileri Metro İstanbul kaynağından sağlanır."
      />
    </div>
  );
}
