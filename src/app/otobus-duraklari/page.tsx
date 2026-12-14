import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { getStopGroups } from '@/services/bus-directory';
import { slugify } from '@/lib/slugify';

type Props = { searchParams: Promise<{ q?: string | string[] }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q } = await searchParams;
  return {
    title: 'İstanbul Otobüs Durakları ve Geçen Hatlar',
    description: 'İETT duraklarını ad veya durak koduyla bulun. İstanbul’da duraktan geçen otobüs hatlarını ve planlanan kalkışları inceleyin.',
    alternates: { canonical: '/otobus-duraklari' },
    ...(q !== undefined && { robots: { index: false, follow: true } }),
  };
}

export default async function StopDirectoryPage({ searchParams }: Props) {
  await connection();
  const { q } = await searchParams;
  const query = typeof q === 'string' ? q.trim().slice(0, 80) : '';
  const term = slugify(query.normalize('NFC'));
  const groups = await getStopGroups().catch(() => null);
  const matches = groups && term.length >= 2
    ? groups.flatMap(({ stops }) => stops.filter(({ code, name }) => code.startsWith(term) || slugify(name.normalize('NFC')).includes(term)))
    : [];
  matches.sort((a, b) => Number(b.code === term) - Number(a.code === term)
    || Number(slugify(b.name.normalize('NFC')) === term) - Number(slugify(a.name.normalize('NFC')) === term));
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">İstanbul Otobüs Durakları</h1>
      <p className="mt-2 text-sm text-gray-600">Duraktan geçen hatları ve kalkışları görmek için İETT durak adını veya kodunu arayın.</p>
      <Breadcrumb className="my-4" items={[{ label: 'Otobüs Durakları' }]} />
      <form method="get" action="/otobus-duraklari" role="search" className="flex max-w-xl gap-2">
        <label htmlFor="stop-search" className="sr-only">Durak adı veya kodu</label>
        <input id="stop-search" type="search" name="q" required minLength={2} maxLength={80} defaultValue={query} placeholder="Durak adı veya kodu"
          className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-gray-900 focus:border-brand-soft-blue" />
        <button type="submit" className="rounded-xl bg-brand-dark-blue px-5 py-3 font-semibold text-white">Ara</button>
      </form>
      {!groups ? (
        <p role="status" className="my-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          İETT durak listesi şu anda alınamadı. Aşağıdaki resmî veri kaynaklarını kullanabilirsiniz.
        </p>
      ) : (
        <>
          {query && (
            <section aria-label="Arama sonuçları" className="my-6">
              <p role="status" className="mb-3 text-sm text-gray-700">
                {matches.length ? matches.length + ' durak bulundu.' : 'Durak bulunamadı. En az iki harf veya rakamla yeniden arayın.'}
                {matches.length > 50 && ' İlk 50 sonuç gösteriliyor. Daha ayrıntılı aramak için durak adını veya kodunu tamamlayın.'}
              </p>
              <ul className="grid gap-2 md:grid-cols-2">
                {matches.slice(0, 50).map(({ name, code, href }) => (
                  <li key={code}><Link href={href} prefetch={false} className="block rounded-xl border border-gray-200 p-3 text-sm hover:border-brand-soft-blue">{name} · {code}</Link></li>
                ))}
              </ul>
            </section>
          )}
          <h2 className="mt-6 mb-3 font-semibold text-brand-dark-blue">Baş harfine göre duraklar</h2>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
            {groups.map(({ key, label, stops, href }) => (
              <li key={key}>
                <Link href={href} prefetch={false} className="block rounded-xl border border-gray-200 bg-white p-3 text-center hover:border-brand-soft-blue">
                  <span className="block font-bold text-brand-dark-blue">{label}</span>
                  <span className="text-xs text-gray-600">{stops.length} durak</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <Link href="/otobus-hatlari/istanbul" prefetch={false} className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-4">İstanbul otobüs hatları</Link>
      <DataSourceNotice sources={['iett', 'ibbOpenData']} />
    </main>
  );
}
