import type { Metadata } from 'next';
import TransitPlanner from '@/components/transit/TransitPlanner';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { parseTransitPlannerUrl } from '@/lib/transit/share-url';
import { getAvailableTransitPilotModes } from '@/lib/transit/snapshot-source';

export const metadata: Metadata = {
  title: 'Yol Tarifi — Toplu Taşıma ile Nasıl Giderim?',
  description:
    'İstanbul’da toplu taşıma rotanızı planlayın. Alternatif rotaları süre, yürüme ve aktarma sayısına göre karşılaştırın.',
  alternates: { canonical: 'https://hizliulasim.com/yol-tarifi' },
};

type YolTarifiPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function YolTarifiPage({ searchParams }: YolTarifiPageProps) {
  const [params, pilotModes] = await Promise.all([searchParams, getAvailableTransitPilotModes(new Date())]);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string') query.set(key, value);
  }
  const initialState = parseTransitPlannerUrl(query);
  const shortcut = query.get('shortcut');
  const initialShortcut = shortcut === 'home' || shortcut === 'work' ? shortcut : undefined;
  const initialPharmaciesOpen = query.get('katman') === 'eczaneler';
  if ((initialState.travelMode === 'metro' || initialState.travelMode === 'minibus')
    && !pilotModes.includes(initialState.travelMode)) initialState.travelMode = 'transit';
  const mapboxToken = process.env.MAPBOX_PUBLIC_ACCESS_TOKEN?.trim();

  return (
    <main data-transit-map-screen className="relative isolate h-dvh w-full overflow-hidden bg-gray-100">
      <TransitPlanner
        key={JSON.stringify([initialState, initialShortcut, initialPharmaciesOpen])}
        variant="full"
        initialState={initialState}
        initialShortcut={initialShortcut}
        initialPharmaciesOpen={initialPharmaciesOpen}
        pilotModes={pilotModes}
        mapboxAccessToken={mapboxToken?.startsWith('pk.') ? mapboxToken : undefined}
        sourceNotice={(
          <DataSourceNotice
            sources={[
              'ibbOpenData', 'openStreetMap',
              ...(pilotModes.includes('metro') ? ['metroIstanbul' as const] : []),
              ...(pilotModes.includes('minibus') ? ['ibbMinibus' as const] : []),
            ]}
            note={`Toplu taşıma rotaları İETT GTFS verisi kullanılarak hesaplanır.${pilotModes.length ? ' Pilot hatların kapsamı sınırlıdır ve süreleri tahminidir.' : ''} Tuvalet noktaları İBB ve OpenStreetMap kaynaklarından gelir. AVM, cami ve benzin istasyonu pinleri mekânın konumunu gösterebilir.`}
            className="mt-2! border-gray-200 bg-white shadow-lg"
          />
        )}
      />
    </main>
  );
}
