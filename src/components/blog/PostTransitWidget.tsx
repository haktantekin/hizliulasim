import Link from 'next/link';
import { Navigation, Route } from 'lucide-react';
import TransitPlanner from '@/components/transit/TransitPlanner';
import { getAnonymousAnalyticsSecret } from '@/lib/anonymousAnalyticsSecret';
import { placeRoute } from '@/lib/maps/road-url';
import { guideName } from '@/lib/articlePublication';
import GuideMapLinks from './GuideMapLinks';

interface PostTransitWidgetProps {
  postTitle: string;
  destination: { latitude: number; longitude: number };
  useDirectionsLink?: boolean;
}

export default function PostTransitWidget({ postTitle, destination, useDirectionsLink }: PostTransitWidgetProps) {
  const mapboxToken = process.env.MAPBOX_PUBLIC_ACCESS_TOKEN?.trim();
  if (useDirectionsLink) {
    const { latitude, longitude } = destination;
    const google = new URLSearchParams({
      api: '1',
      query: `${latitude},${longitude}`,
      utm_source: 'hizliulasim.com',
      utm_medium: 'referral',
      utm_campaign: 'place_details_search',
    });
    const yandex = new URLSearchParams({
      text: `${latitude},${longitude}`,
      ll: `${longitude},${latitude}`,
      z: '17',
    });

    return (
      <div className="mb-3 grid grid-cols-2 items-center gap-2 md:mb-6 md:flex md:flex-wrap">
        <Link
          href={placeRoute({ ...destination, name: guideName(postTitle) })}
          data-analytics-action="guide_route"
          prefetch={false}
          className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-dark-blue px-4 py-2 text-sm font-semibold text-white hover:bg-brand-soft-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue"
        >
          <Route aria-hidden="true" className="size-4 shrink-0" />
          Yol Tarifi Al
        </Link>
        <GuideMapLinks
          links={{ google: `https://www.google.com/maps/search/?${google}`, yandex: `https://yandex.com.tr/maps/?${yandex}` }}
          countClicks={Boolean(getAnonymousAnalyticsSecret())}
        />
      </div>
    );
  }

  return (
    <section className="mb-6 rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Navigation aria-hidden="true" className="size-5 text-brand-orange" />
        <h2 className="text-sm font-bold text-gray-900">Yol Tarifi</h2>
      </div>
      <TransitPlanner mapboxAccessToken={mapboxToken?.startsWith('pk.') ? mapboxToken : undefined} variant="detail" fixedDestination={{ ...destination, name: postTitle }} />
    </section>
  );
}
