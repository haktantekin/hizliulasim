import { Suspense } from 'react';
import HomeNearbyDepartures from "@/components/home/HomeNearbyDepartures";
import HomeNearbyPharmacies from "@/components/home/HomeNearbyPharmacies";
import HomeFavoriteBus from "@/components/home/HomeFavoriteBus";
import HomeFavoriteStops from "@/components/home/HomeFavoriteStops";
import HomeSearchBar from "@/components/home/HomeSearchBar";
import DistrictIsparkWidget from "@/components/home/DistrictIsparkWidget";
import TransitDirectionsWidget from "@/components/home/TransitDirectionsWidget";
import TransitFareCalculator from "@/components/transit/TransitFareCalculator";
import AvmPostsRow from "@/components/home/AvmPostsRow";
import HospitalPostsRow from "@/components/home/HospitalPostsRow";
import OfficialOfficesPostsRow from "@/components/home/OfficialOfficesPostsRow";
import MuseumPostsRow from "@/components/home/MuseumPostsRow";
import TransitStructuresPostsRow from "@/components/home/TransitStructuresPostsRow";
import type { Metadata } from 'next';
import { fetchPageSeoBySlug } from '@/services/wordpress';
import StructuredData from '@/components/seo/StructuredData';
import { buildSiteEntitySchema } from '@/lib/entitySchema';
import { canonicalMetadata } from '@/lib/seoMetadata';

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPageSeoBySlug('anasayfa');
  return {
    ...canonicalMetadata('/'),
    title: (seo?.title?.replace(/\s*[-–—|]\s*Hızlı Ulaşım\s*$/u, '') || 'Yol Tarifi, Otobüs Saatleri ve Duraklar') + ' | Hızlı Ulaşım',
    description: seo?.description || 'İstanbul’da toplu taşıma rotanızı planlayın. İstanbul, Ankara ve İzmir otobüs saatlerini inceleyin, İETT duraklarından geçen hatları bulun.',
    openGraph: seo?.ogImages ? { images: seo.ogImages.map(i => ({ url: i.url, width: i.width, height: i.height, alt: i.alt })) } : undefined,
    robots: seo?.robots ? { index: seo.robots.index, follow: seo.robots.follow } : undefined,
  };
}
import LatestPostsRow from "../components/home/LatestPostsRow";
import SaatBilgileriRow from "../components/home/SaatBilgileriRow";
import HomeActionLinks from "../components/home/HomeActionLinks";
import TodayIstanbulPanel from "../components/home/TodayIstanbulPanel";
import { ChevronDown } from "lucide-react";

export default function Home() {
  return (
    <div className="relative container mx-auto h-auto px-4 pt-4 pb-4 sm:pt-6">
      <StructuredData
        id="schema-site-entities"
        data={buildSiteEntitySchema(process.env.NEXT_PUBLIC_SITE_URL)}
      />
      <div className="grid grid-cols-1 gap-3 sm:gap-4">
        <HomeSearchBar />
        <HomeFavoriteBus />
        <HomeFavoriteStops />
        <section aria-labelledby="home-transport-tools" className="space-y-3">
          <h2 id="home-transport-tools" className="text-lg font-bold text-brand-dark-blue">Hızlı Ulaşım - Ulaşım Araçları</h2>
          <HomeActionLinks />
          <DistrictIsparkWidget />
        </section>
        <TransitDirectionsWidget />
      </div>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
        <HomeNearbyDepartures />
        <HomeNearbyPharmacies />
        <TodayIstanbulPanel />
      </div>

      <div className="mt-6">
        <TransitFareCalculator home />
      </div>

      <section aria-label="Rehber ve saat bilgileri" className="mt-7 min-w-0 space-y-6">
        <Suspense fallback={null}>
          <LatestPostsRow />
        </Suspense>
        <Suspense fallback={null}>
          <SaatBilgileriRow />
        </Suspense>
        <details className="group rounded-xl border border-gray-200 bg-white">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-brand-dark-blue hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue [&::-webkit-details-marker]:hidden">
            Rehber kategorileri
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
          </summary>
          <div className="space-y-6 border-t border-gray-100 px-3 py-4">
            <Suspense fallback={null}>
              <TransitStructuresPostsRow />
              <AvmPostsRow />
              <HospitalPostsRow />
              <OfficialOfficesPostsRow />
              <MuseumPostsRow />
            </Suspense>
          </div>
        </details>
      </section>
    </div>
  );
}
