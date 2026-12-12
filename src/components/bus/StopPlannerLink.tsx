import Link from 'next/link';
import { Navigation } from 'lucide-react';
import { buildTransitPlannerStopOriginUrl } from '@/lib/transit/share-url';
import type { StopPageData } from './iett-page-data';

export default function StopPlannerLink({ stop }: { stop: StopPageData['stop'] }) {
  const href = buildTransitPlannerStopOriginUrl(stop);
  if (!href) return null;

  return (
    <Link
      href={href}
      prefetch={false}
      className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-xl bg-brand-dark-blue px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-soft-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue"
    >
      <Navigation aria-hidden="true" className="size-4 shrink-0" />
      Bu duraktan yol tarifi al
    </Link>
  );
}
