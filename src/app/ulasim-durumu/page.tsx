import type { Metadata } from 'next';
import Link from 'next/link';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import UlasimDurumuClient from './UlasimDurumuClient';

export const metadata: Metadata = {
  title: 'İstanbul Ulaşım Durumu ve Güncel Uyarılar',
  description: 'İETT otobüsleri ve Metro İstanbul hatları için güncel ulaşım uyarılarını hat bazında takip edin.',
  alternates: { canonical: 'https://hizliulasim.com/ulasim-durumu' },
};

export default function UlasimDurumuPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:py-8">
      <nav aria-label="Sayfa konumu" className="mb-5 text-xs text-gray-600">
        <Link href="/" className="hover:text-brand-orange">Ana Sayfa</Link>
        <span aria-hidden="true" className="mx-1.5">/</span>
        <span aria-current="page" className="text-gray-900">Ulaşım Durumu</span>
      </nav>

      <div className="mb-6 max-w-2xl">
        <h1 className="text-2xl font-bold text-brand-dark-blue sm:text-3xl">İstanbul Ulaşım Durumu</h1>
        <p className="mt-2 text-sm leading-6 text-gray-600">
          İETT ve Metro İstanbul hatlarını etkileyen güncel duyuruları tek yerde görün. Uyarılar bilgilendirme amaçlıdır;
          yol tarifleri duyuru metnine göre otomatik değiştirilmez.
        </p>
      </div>

      <nav className="mb-4 flex flex-wrap gap-4 text-sm font-semibold text-brand-dark-blue underline">
        <Link href="/engelsiz-erisim">Asansör ve yürüyen merdiven uyarıları</Link>
        <Link href="/otobus-hatlari/izmir#eshot-duyurular">İzmir ESHOT duyuruları</Link>
      </nav>
      <UlasimDurumuClient />

      <DataSourceNotice
        sources={['iett', 'metroIstanbul']}
        note="Duyurular İETT ve Metro İstanbul kaynaklarından sağlanır; ilgili resmî bağlantı bulunan uyarılar doğrudan kaynağa açılır."
      />
    </main>
  );
}
