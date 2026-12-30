import { Suspense } from 'react';
import { hasIstanbulArchive, readIettLineLink } from '@/lib/maps/istanbul-archive';
import { venueCity } from '@/lib/workplaces';
import type { Metadata } from 'next';
import Link from 'next/link';
import StructuredData from '@/components/seo/StructuredData';
import plannerSchema from '@/lib/transit/planner-schema.json';
import RoadDirections from '@/components/transit/RoadDirections';
import { readRoadTarget } from '@/lib/maps/road-url';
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
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string') query.set(key, value);
  }
  const mapboxToken = process.env.MAPBOX_PUBLIC_ACCESS_TOKEN?.trim();
  const direct = readRoadTarget(query);
  if (direct) return <RoadDirections key={JSON.stringify(direct)} {...direct}
    accessToken={mapboxToken?.startsWith('pk.') ? mapboxToken : undefined} />;
  const { locateOrigin, ...initialState } = parseTransitPlannerUrl(query);
  const requestLine = query.has('hat') && !initialState.origin && !initialState.destination && !query.has('katman');
  // A bus line is local. Stream the optional metro/minibus availability
  // separately so a remote routing feed cannot hold up the line map.
  const modes = getAvailableTransitPilotModes(new Date());
  const [istanbulMap, line] = await Promise.all([
    hasIstanbulArchive(), requestLine ? readIettLineLink(query) : undefined,
  ]);
  const initialService = istanbulMap ? line : undefined;
  if (requestLine && !initialService) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-5 py-12">
        <h1 className="text-xl font-bold">Hat haritası açılamadı</h1>
        <p>Bu hat ve yön için harita verisi bulunamadı. Hat listesinden güncel güzergâhı seçebilirsin.</p>
        <div className="flex gap-5 font-semibold text-brand-soft-blue">
          <Link href="/otobus-hatlari">Otobüs Hatları</Link>
          <Link href="/yol-tarifi">Yol Tarifi</Link>
        </div>
      </main>
    );
  }
  const shortcut = query.get('shortcut');
  const initialShortcut = shortcut === 'home' || shortcut === 'work' ? shortcut : undefined;
  const layer = query.get('katman');
  const initialPharmaciesOpen = layer === 'eczaneler';
  const initialParkingOpen = layer === 'otoparklar';
  const initialFuelOpen = layer === 'benzin-istasyonlari';
  const initialDirectory = layer === 'yakindaki-kafeler' ? 'cafes'
    : layer === 'calisilabilecek-mekanlar' ? 'work'
    : layer === 'yakindaki-kutuphaneler' ? 'library'
    : layer === 'semt-pazarlari' ? 'market'
    : layer === 'taksi-duraklari' ? 'taxi'
    : layer === 'halk-ekmek-bufeleri' ? 'bread'
    : layer === 'ucretsiz-wifi-noktalari' ? 'wifi'
    : layer === 'kargo-teslimat-noktalari' ? 'cargo'
    : layer === 'atmler' ? 'atms' : layer === 'saglik-ocaklari' ? 'clinics' : undefined;
  const initialVenueCity = initialDirectory === 'cafes' || initialDirectory === 'work' ? venueCity(query.get('il')) : undefined;
  const initialToiletsOpen = layer === 'tuvaletler';
  if (initialShortcut || initialPharmaciesOpen || initialToiletsOpen || initialFuelOpen || initialParkingOpen || initialDirectory) delete initialState.destinationQuery;
  const autoStart = !initialShortcut && !initialPharmaciesOpen && !initialState.arrivalAt
    && initialState.origin && initialState.destination;
  const pilotModes = initialService && initialState.travelMode !== 'minibus' ? modes : await modes;
  if (initialState.travelMode === 'minibus'
    && !(await pilotModes).includes(initialState.travelMode)) initialState.travelMode = 'transit';

  return (
    <main data-transit-map-screen className="relative isolate h-dvh w-full overflow-hidden bg-gray-100">
      <StructuredData id="schema-route-planner" data={plannerSchema} />
      <TransitPlanner
        key={JSON.stringify([initialState, initialShortcut, layer, initialVenueCity, locateOrigin, initialService])}
        variant="full"
        istanbulMap={istanbulMap}
        initialService={initialService}
        centerOnOpen={!requestLine && !layer && !initialShortcut && !initialState.origin && !initialState.destination
          && !initialState.destinationQuery && !locateOrigin && !query.has('m') && !query.has('il')}
        initialState={autoStart ? { ...initialState, departureAt: new Date().toISOString() } : initialState}
        initialLocateOrigin={locateOrigin && !initialShortcut && !initialPharmaciesOpen && !initialToiletsOpen && !initialFuelOpen && !initialParkingOpen && !initialDirectory}
        initialShortcut={initialShortcut}
        initialPharmaciesOpen={initialPharmaciesOpen}
        initialToiletsOpen={initialToiletsOpen}
        initialFuelOpen={initialFuelOpen}
        initialDirectory={initialDirectory}
        initialVenueCity={initialVenueCity}
        initialParkingOpen={initialParkingOpen}
        pilotModes={pilotModes}
        mapboxAccessToken={mapboxToken?.startsWith('pk.') ? mapboxToken : undefined}
        sourceNotice={(
          <div className="max-h-[60dvh] overflow-auto rounded-xl bg-white p-3 text-sm shadow-lg">
            <p>İstanbul’da başlangıç ve varış noktalarını seçin. Toplu taşıma rotalarını süre, yürüyüş ve aktarma sayısına göre karşılaştırın.</p>
            <nav aria-label="Yol tarifi rehberleri" className="mt-2 grid gap-2 text-brand-dark-blue underline">
              <Link href="/otobus-hatlari">Otobüs saatleri</Link>
              <Link href="/kargo-teslimat-noktalari">Kargo ve Teslimat Noktaları</Link>
              <Link href="/ucretsiz-wifi-noktalari">Ücretsiz Wi-Fi Noktaları</Link>
              <Link href="/halk-ekmek-bufeleri">Halk Ekmek Büfeleri</Link>
              <Link href="/taksi-duraklari">Taksi Durakları</Link>
              <Link href="/semt-pazarlari">Semt Pazarları</Link>
              <Link href="/yakindaki-kutuphaneler">Kütüphaneler</Link>
              <Link href="/yakindaki-kafeler">Yakınımdaki Kafeler</Link>
              <Link href="/calisilabilecek-mekanlar">Çalışılabilecek Mekanlar</Link>
              <Link href="/atmler">ATM’ler</Link>
              <Link href="/saglik-ocaklari">Sağlık Ocakları</Link>
              <Link href="/otobus-duraklari">İstanbul otobüs durakları</Link>
              <Link href="/ulasim-rehberi">Ulaşım rehberleri</Link>
              <Link href="/ulasim-rehberi/otogarlar/esenler-otogarina-nasil-giderim">Esenler Otogarı yol tarifi</Link>
              <Link href="/ulasim-rehberi/hastaneler/cam-ve-sakura-devlet-hastanesi">Çam ve Sakura Şehir Hastanesi yol tarifi</Link>
            </nav>
            <Suspense fallback={null}>
              <PlannerSources modes={modes} />
            </Suspense>
          </div>
        )}
      />
    </main>
  );
}

async function PlannerSources({ modes }: { modes: ReturnType<typeof getAvailableTransitPilotModes> }) {
  const pilotModes = await modes;
  return (
    <DataSourceNotice
      sources={[
        'ibbOpenData', 'openStreetMap', 'ispark', 'googleMaps', 'pharmacySchedule', 'ibbCityMap', 'familyHealth', 'konyaAtms', 'overturePlaces',
        ...(pilotModes.includes('metro') ? ['metroIstanbul' as const] : []),
        ...(pilotModes.includes('minibus') ? ['ibbMinibus' as const] : []),
      ]}
      note={`Toplu taşıma rotaları İETT GTFS verisiyle hesaplanır. Gerektiğinde Google Maps üzerinden ek rota aranır.${pilotModes.length ? ' Pilot hatların kapsamı sınırlıdır ve süreleri tahminidir.' : ''} Kütüphane konumları belediyeler, OpenStreetMap ve Overture Maps verilerine dayanır. Semt pazarları, taksi durakları, Halk Ekmek büfeleri ve Wi-Fi noktaları belediye verilerine dayanır. Kargo ve teslimat noktaları OpenStreetMap ve Overture Maps verilerinden derlendi. Sağlık ocakları ile ATM konumları resmî kayıtlar, OpenStreetMap ve Overture Maps verilerinden derlenmiştir. Tahmini konumları gitmeden önce teyit edin. Otoparklar İSPARK ve OpenStreetMap, benzin istasyonları OpenStreetMap verilerine dayanır. Tuvalet noktaları İBB ve OpenStreetMap kaynaklarından gelir. AVM, cami ve benzin istasyonu pinleri mekânın konumunu gösterebilir.`}
      className="mt-2! border-gray-200 bg-white shadow-lg"
    />
  );
}
