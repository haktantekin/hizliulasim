import Link from 'next/link';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { connection } from 'next/server';
import { getGaziantepDirectory } from '@/services/gaziantep';
import GaziantepSourceDate from './GaziantepSourceDate';
import { gaziantepPath, gaziantepRoot } from '@/lib/gaziantep';
import GaziantepList from './GaziantepList';

export const metadata = {
  title: 'Gaziantep Otobüs Hatları ve Sefer Saatleri',
  description: 'Gaziantep otobüs, tramvay ve Gaziray hatlarını, planlı saatleri ve güzergâhları inceleyin.',
  alternates: { canonical: gaziantepRoot },
};

export default async function Page() {
  await connection();
  const index = await getGaziantepDirectory();
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Gaziantep Otobüs Hatları</h1>
      <p className="mt-2 text-sm text-slate-600">
        GAZİULAŞ haftalık tarifesi · Kaynak tarihi <GaziantepSourceDate value={index.sourceUpdatedAt} />
      </p>
      <Breadcrumb
        className="my-4"
        items={[{ label: 'Otobüs Hatları', href: '/otobus-hatlari' }, { label: 'Gaziantep' }]}
      />
      <nav
        className="mb-5 flex flex-wrap gap-2 text-sm font-semibold text-brand-dark-blue"
        aria-label="Gaziantep ulaşımı"
      >
        <Link href="/gaziantep-kart" className="rounded-lg bg-blue-50 p-3">
          Gaziantep Kart dolum ve ücretler
        </Link>
        {index.lines
          .filter((l) => l.mode !== 'Otobüs')
          .map((l) => (
            <Link
              className="rounded-lg border border-gray-200 bg-white p-3"
              href={gaziantepPath(l.code)}
              key={l.code}
            >
              {l.mode} {l.code}
            </Link>
          ))}
      </nav>
      <GaziantepList lines={index.lines.filter((l) => l.mode === 'Otobüs')} />
      <DataSourceNotice sources={['gaziantepGtfs', 'gaziantepLicense']} />
    </main>
  );
}
