import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { mobileAgents, mobilePlatform } from '@/lib/mobileDownload';
import { after } from 'next/server';
import { loadGuidePoints } from '@/services/guide-points-cache';
import StructuredData from '@/components/seo/StructuredData';
import plannerSchema from '@/lib/transit/planner-schema.json';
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

async function initialGuidePoints() {
  const userAgent = (await headers()).get('user-agent') ?? '';
  if (mobileAgents.app.test(userAgent) || mobilePlatform({ userAgent, maxTouchPoints: 0 })) return;

  // The normal client loader remains available on a slow or unavailable CMS.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pending = loadGuidePoints().catch(() => undefined);
    const guides = await Promise.race([
      pending,
      new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), 500); }),
    ]);
    // Keep the in-flight cache fill alive when a cold serverless request ends.
    if (!guides) after(async () => { await pending; });
    return guides;
  } finally {
    clearTimeout(timer);
  }
}

export default async function YolTarifiPage({ searchParams }: YolTarifiPageProps) {
  const [params, pilotModes, guides] = await Promise.all([
    searchParams, getAvailableTransitPilotModes(new Date()), initialGuidePoints(),
  ]);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string') query.set(key, value);
  }
  const { locateOrigin, ...initialState } = parseTransitPlannerUrl(query);
  const shortcut = query.get('shortcut');
  const initialShortcut = shortcut === 'home' || shortcut === 'work' ? shortcut : undefined;
  const layer = query.get('katman');
  const initialPharmaciesOpen = layer === 'eczaneler';
  const initialToiletsOpen = layer === 'tuvaletler';
  if (initialShortcut || initialPharmaciesOpen || initialToiletsOpen) delete initialState.destinationQuery;
  const autoStartWalking = initialToiletsOpen && !initialShortcut && initialState.travelMode === 'walking'
    && initialState.origin && initialState.destination;
  if ((initialState.travelMode === 'metro' || initialState.travelMode === 'minibus')
    && !pilotModes.includes(initialState.travelMode)) initialState.travelMode = 'transit';
  const mapboxToken = process.env.MAPBOX_PUBLIC_ACCESS_TOKEN?.trim();

  return (
    <main data-transit-map-screen className="relative isolate h-dvh w-full overflow-hidden bg-gray-100">
      <StructuredData id="schema-route-planner" data={plannerSchema} />
      <TransitPlanner
        initialGuides={guides}
        key={JSON.stringify([initialState, initialShortcut, layer, locateOrigin])}
        variant="full"
        initialState={autoStartWalking ? { ...initialState, departureAt: new Date().toISOString() } : initialState}
        initialLocateOrigin={locateOrigin && !initialShortcut && !initialPharmaciesOpen && !initialToiletsOpen}
        initialShortcut={initialShortcut}
        initialPharmaciesOpen={initialPharmaciesOpen}
        initialToiletsOpen={initialToiletsOpen}
        pilotModes={pilotModes}
        mapboxAccessToken={mapboxToken?.startsWith('pk.') ? mapboxToken : undefined}
        sourceNotice={(
          <div className="max-h-[60dvh] overflow-auto rounded-xl bg-white p-3 text-sm shadow-lg">
            <p>İstanbul’da başlangıç ve varış noktalarını seçin. Toplu taşıma rotalarını süre, yürüyüş ve aktarma sayısına göre karşılaştırın.</p>
            <nav aria-label="Yol tarifi rehberleri" className="mt-2 grid gap-2 text-brand-dark-blue underline">
              <Link href="/otobus-hatlari">Otobüs saatleri</Link>
              <Link href="/otobus-duraklari">İstanbul otobüs durakları</Link>
              <Link href="/ulasim-rehberi">Ulaşım rehberleri</Link>
              <Link href="/ulasim-rehberi/otogarlar/esenler-otogarina-nasil-giderim">Esenler Otogarı yol tarifi</Link>
              <Link href="/ulasim-rehberi/hastaneler/cam-ve-sakura-devlet-hastanesi">Çam ve Sakura Şehir Hastanesi yol tarifi</Link>
            </nav>
          <DataSourceNotice
            sources={[
              'ibbOpenData', 'openStreetMap', 'ispark',
              ...(pilotModes.includes('metro') ? ['metroIstanbul' as const] : []),
              ...(pilotModes.includes('minibus') ? ['ibbMinibus' as const] : []),
            ]}
            note={`Toplu taşıma rotaları İETT GTFS verisi kullanılarak hesaplanır.${pilotModes.length ? ' Pilot hatların kapsamı sınırlıdır ve süreleri tahminidir.' : ''} Tuvalet noktaları İBB ve OpenStreetMap kaynaklarından gelir. AVM, cami ve benzin istasyonu pinleri mekânın konumunu gösterebilir.`}
            className="mt-2! border-gray-200 bg-white shadow-lg"
          />
          </div>
        )}
      />
    </main>
  );
}
