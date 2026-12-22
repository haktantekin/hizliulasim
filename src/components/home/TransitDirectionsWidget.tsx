'use client';

import { Map, Search } from 'lucide-react';
import { useEffect, useReducer } from 'react';
import Link from 'next/link';
import TransitLocationField from '@/components/transit/TransitLocationField';
import { useHasOfflineTransitRoute } from '@/components/transit/useHasOfflineTransitRoute';
import { useSavedTransit } from '@/components/transit/useSavedTransit';
import { useTransitLocationLookup } from '@/components/transit/useTransitLocationLookup';
import { createPlannerState, reducePlanner } from '@/lib/transit/presentation';
import { buildTransitPlannerDestinationUrl } from '@/lib/transit/share-url';
import HomeSearchBar from './HomeSearchBar';
import HomeTransitShortcuts from './HomeTransitShortcuts';

export default function TransitDirectionsWidget() {
  const [{ destination }, dispatch] = useReducer(reducePlanner, {}, createPlannerState);
  const savedTransit = useSavedTransit();
  const hasOfflineRoute = useHasOfflineTransitRoute();

  useTransitLocationLookup('destination', destination.lookup, dispatch);
  useEffect(() => {
    if (destination.value) {
      // A document load applies the planner's referrer policy and telemetry sanitization.
      window.location.assign(buildTransitPlannerDestinationUrl(destination.value));
    }
  }, [destination.value]);

  return (
    <section aria-labelledby="home-directions-heading" className="grid gap-3 rounded-2xl border border-blue-100 bg-blue-50/60 p-3 sm:gap-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h1 id="home-directions-heading" className="text-xl leading-tight font-bold text-brand-dark-blue sm:text-2xl">Yol Tarifi, Otobüs Saatleri ve Duraklar</h1>
        <Link href="/yol-tarifi" prefetch={false} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold whitespace-nowrap text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue sm:px-2 sm:text-sm">
          <Map aria-hidden="true" className="size-4" /> Haritayı aç
        </Link>
      </div>
      <div data-tip="destination" className="[&_input]:min-h-12">
        <TransitLocationField role="destination" label="Nereye gidiyorsun?" {...destination} allowCurrentLocation={false}
          savedLocations={savedTransit.saved} dispatch={dispatch} />
      </div>
      <hr className="border-slate-300" />
      <HomeTransitShortcuts {...savedTransit} hasOfflineRoute={hasOfflineRoute} />
      <details>
        <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-brand-soft-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand-soft-blue [&::-webkit-details-marker]:hidden">
          <Search aria-hidden="true" className="size-4" /> İETT hattı ara (ör. 500T)
        </summary>
        <div className="mt-2"><HomeSearchBar busOnly /></div>
      </details>
    </section>
  );
}
