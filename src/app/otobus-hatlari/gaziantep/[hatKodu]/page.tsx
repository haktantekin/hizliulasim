import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { gaziantepRoot, gaziantepPath } from '@/lib/gaziantep';
import { getGaziantepLine } from '@/services/gaziantep';
import { connection } from 'next/server';
import GaziantepSourceDate from '../GaziantepSourceDate';
import GaziantepDetail from './GaziantepDetail';

type Props = { params: Promise<{ hatKodu: string }> };

export async function generateMetadata({ params }: Props) {
  const line = await getGaziantepLine((await params).hatKodu);
  if (!line) notFound();
  return {
    title: 'Gaziantep ' + line.code + ' ' + line.mode + ' Hattı – Sefer Saatleri ve Duraklar',
    description: line.name + ' hattının haftalık tarifesi, güzergâh haritası ve sıralı durakları.',
    alternates: { canonical: gaziantepPath(line.code) },
  };
}

export default async function Page({ params }: Props) {
  await connection();
  const { hatKodu } = await params;
  const line = await getGaziantepLine(hatKodu);
  if (!line) notFound();
  if (hatKodu !== line.code.toLowerCase()) permanentRedirect(gaziantepPath(line.code));
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">
        Gaziantep{' '}
        <span className="rounded-lg bg-brand-soft-blue px-3 py-1 text-lg text-white">{line.code}</span>{' '}
        {line.mode} Hattı
      </h1>
      <p className="mt-2 text-sm text-gray-600">{line.name}</p>
      <Breadcrumb
        className="my-4"
        items={[
          { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
          { label: 'Gaziantep', href: gaziantepRoot },
          { label: line.code },
        ]}
      />
      <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
        <GaziantepSourceDate value={line.sourceUpdatedAt} /> tarihli haftalık plan. Güncel saatler ve özel gün
        seferleri değişebilir.{' '}
        <a
          href="https://online.gaziantepkart.com.tr/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline"
        >
          Gaziantep Kart’ta kontrol et
        </a>
      </p>
      <GaziantepDetail
        key={line.code}
        code={line.code}
        directions={line.directions}
        bus={line.mode === 'Otobüs'}
      />
      <Link
        href="/gaziantep-kart"
        className="mt-5 inline-block text-sm font-semibold text-brand-dark-blue underline"
      >
        Gaziantep Kart dolum noktaları ve ücretleri
      </Link>
      <DataSourceNotice
        sources={['gaziantepGtfs', 'gaziantepLicense', 'openStreetMap']}
        note="GTFS verileri yöne ve hizmet gününe göre gruplandırılmıştır."
      />
    </main>
  );
}
