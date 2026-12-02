import type { Metadata } from 'next';
import TransitPlanner from '@/components/transit/TransitPlanner';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { parseTransitPlannerUrl } from '@/lib/transit/share-url';

export const metadata: Metadata = {
  title: 'Yol Tarifi — Toplu Taşıma ile Nasıl Giderim?',
  description:
    'İstanbul’da toplu taşıma rotanızı İETT GTFS verileriyle planlayın. Alternatif rotaları süre, yürüme ve aktarma sayısına göre karşılaştırın.',
  alternates: { canonical: 'https://hizliulasim.com/yol-tarifi' },
};

type YolTarifiPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function YolTarifiPage({ searchParams }: YolTarifiPageProps) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === 'string') query.set(key, value);
  }
  const initialState = parseTransitPlannerUrl(query);
  const mapboxToken = process.env.MAPBOX_PUBLIC_ACCESS_TOKEN?.trim();

  return (
    <main data-transit-map-screen className="relative isolate h-dvh w-full overflow-hidden bg-gray-100">
      <TransitPlanner
        key={JSON.stringify(initialState)}
        variant="full"
        initialState={initialState}
        mapboxAccessToken={mapboxToken?.startsWith('pk.') ? mapboxToken : undefined}
        sourceNotice={(
          <DataSourceNotice
            sources={['ibbOpenData', 'openStreetMap']}
            note="Toplu taşıma rotaları İETT GTFS verisi kullanılarak hesaplanır. Tuvalet noktaları İBB ve OpenStreetMap kaynaklarından gelir. AVM, cami ve benzin istasyonu pinleri mekânın konumunu gösterebilir."
            className="mt-2! border-gray-200 bg-white shadow-lg"
          />
        )}
      />
    </main>
  );
}
