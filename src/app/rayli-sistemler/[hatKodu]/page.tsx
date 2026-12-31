import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import MetroHatDetailClient from '@/components/metro/MetroHatDetailClient';
import { getMetroLineCodes, getMetroSnapshot } from '@/services/metro';
import { buildMetroDetailHeadings, initialMetroRoute, metroLinePath } from '@/lib/metroRoutes';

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

  const title = code === 'M1A' ? 'M1A Metro Saatleri ve Durakları – Yenikapı–Atatürk Havalimanı'
    : headings?.title ?? `${code} Hattı - İstasyon, Sefer Saatleri ve Güzergah`;
  const description = code === 'M1A'
    ? 'M1A metrosunun Yenikapı ile Atatürk Havalimanı arasındaki duraklarını, ilk ve son sefer saatlerini ve Otogar’da M1B ile ayrıldığı noktayı inceleyin.'
    : headings
    ? `${headings.line} için ilk ve son sefer saatlerini, istasyonları, güzergâh haritasını ve hat duyurularını inceleyin.`
    : `İstanbul ${code} raylı sistem hattı: istasyonlar, sefer saatleri, canlı hizmet durumu ve duyurular.`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${headings ? title : `${code} Hattı`} | Hızlı Ulaşım`,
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
  const initialRoute = code === 'M1A'
    ? await getMetroSnapshot().then(snapshot => initialMetroRoute(code, snapshot)).catch(() => undefined)
    : undefined;

  return (
    <div className="container mx-auto px-4 py-6">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <span className="bg-brand-soft-blue text-white text-lg font-bold px-3 py-1 rounded-lg">
            {code}
          </span>
          <h1 className="text-xl md:text-2xl font-bold text-gray-900">
            {code === 'M1A' ? 'Yenikapı – Atatürk Havalimanı Metro Hattı' : headings?.line ?? `${code} Hattı`}
          </h1>
        </div>
        <p className="text-sm text-gray-500 [&_a]:font-semibold [&_a]:underline">
          {code === 'M1A' ? (
            <>Yenikapı’dan <Link href="/ulasim-rehberi/otogarlar/esenler-otogarina-nasil-giderim">Esenler Otogarı’na</Link> kadar M1A ve M1B aynı istasyonlarda durur. Merter, Zeytinburnu, Yenibosna veya İstanbul Fuar Merkezi’ne gidecekseniz Atatürk Havalimanı yönündeki M1A trenine binin. <Link href="/rayli-sistemler/M1B">M1B</Link> Otogar’dan sonra Esenler ve Kirazlı yönüne ayrılır.</>
          ) : code === 'M1B' ? (
            <>M1B, Yenikapı ile Kirazlı arasında çalışır. Otogar’dan sonra Merter veya Yenibosna yönüne devam etmek için <Link href="/rayli-sistemler/M1A">M1A Yenikapı – Atatürk Havalimanı metrosunu</Link> kullanın.</>
          ) : code === 'M3' ? (
            <>M3 ile <Link href="/ulasim-rehberi/mekanlar/istoc">İSTOÇ Ticaret Merkezi’ne</Link> gitmek için İSTOÇ istasyonunda inin. Kayaşehir Merkez yönünde Mahmutbey’den, Bakırköy Sahil yönünde İkitelli Sanayi’den sonraki duraktır.</>
          ) : 'Raylı sistem hattı: istasyonlar, sefer saatleri ve canlı hizmet durumu'}
        </p>
      </div>

      <Breadcrumb
        className="mb-4"
        items={[
          { label: 'Raylı Sistemler', href: '/rayli-sistemler' },
          { label: code },
        ]}
      />

      <MetroHatDetailClient key={code} hatKodu={code} initialRoute={initialRoute} />

      <DataSourceNotice
        sources={['metroIstanbul', 'metroEquipment', 'ibbOpenDataLicense']}
        note="Hat, istasyon, sefer ve hizmet durumu bilgileri Metro İstanbul kaynağından sağlanır."
      />
    </div>
  );
}
