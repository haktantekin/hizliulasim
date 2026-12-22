import Link from 'next/link';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { cardFares, kioskPoints, type Fare } from '@/lib/gaziantepCard';
import backup from '@/data/gaziantep-card.json';
import CardFinder from './CardFinder';

export const metadata = {
  title: 'Gaziantep Kart Dolum Noktaları ve Ulaşım Ücretleri',
  description:
    'Gaziantep Kart dolum bayilerini haritada arayın. Kart, kredi kartı ve aktarma tarifelerini inceleyin.',
  alternates: { canonical: '/gaziantep-kart' },
};
export const revalidate = 3600;

async function read<T>(path: string, parse: (input: unknown) => T, fallback: T) {
  try {
    const response = await fetch('https://acikveriapi.gaziantep.bel.tr/api/Ulasim/' + path, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5500),
    });
    if (!response.ok) throw Error('Erişim hatası');
    return { data: parse(await response.json()), saved: false };
  } catch {
    return { data: fallback, saved: true };
  }
}
function price(value: string | number | null) {
  return typeof value === 'number'
    ? value.toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' })
    : (value ?? '—');
}
export default async function Page() {
  const [points, fares] = await Promise.all([
    read('KartDolumNoktalari', kioskPoints, backup.points),
    read<Fare[]>('UcretTarifesi', cardFares, backup.fares),
  ]);
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">
        Gaziantep Kart Dolum Noktaları ve Ücretleri
      </h1>
      <Breadcrumb
        className="my-4"
        items={[{ label: 'Gaziantep', href: '/otobus-hatlari/gaziantep' }, { label: 'Gaziantep Kart' }]}
      />
      {points.saved && (
        <p className="mb-3 text-sm text-amber-900">
          Dolum noktaları için {backup.date} tarihli kayıt gösteriliyor.
        </p>
      )}
      <CardFinder points={points.data} />
      <h2 className="mb-2 mt-6 text-lg font-bold text-brand-dark-blue">Ulaşım ücretleri</h2>
      {fares.saved && (
        <p className="text-sm text-amber-900">
          Ücretler {backup.date} tarihli kayıttan alındı. Güncel fiyatlar değişebilir.
        </p>
      )}
      {[...new Set(fares.data.map((f) => f.category))].map((cat) => (
        <details key={cat} className="mt-3 rounded-xl border border-gray-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-brand-dark-blue">{cat}</summary>
          <div className="overflow-x-auto">
            <table className="mt-3 w-full min-w-[34rem] text-left text-sm">
              <thead>
                <tr>
                  {['Tarife', 'Tam', 'İndirimli', 'Öğrenci'].map((n) => (
                    <th key={n} className="p-2">
                      {n}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fares.data
                  .filter((f) => f.category === cat)
                  .map((f, i) => (
                    <tr key={i} className="border-t border-gray-100">
                      <th scope="row" className="p-2 font-normal">
                        {f.label}
                      </th>
                      {f.prices.map((p, j) => (
                        <td key={j} className="p-2">
                          {price(p)}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
      <Link
        href="/otobus-hatlari/gaziantep"
        className="mt-5 inline-block text-sm font-semibold text-brand-dark-blue underline"
      >
        Gaziantep hatları ve saatleri
      </Link>
      <DataSourceNotice sources={['gaziantepCard', 'gaziantepFare', 'gaziantepLicense', 'openStreetMap']} />
    </main>
  );
}
