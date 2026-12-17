'use client';

import type { MouseEvent } from 'react';
import { ExternalLink } from 'lucide-react';
import { reportAnonymousStatistic } from '@/components/analytics/trafficCheck';

type MapProvider = 'google' | 'yandex';

const providers = [
  { id: 'google', label: 'Google Maps’te Aç' },
  { id: 'yandex', label: 'Yandex Maps’te Aç' },
] as const;

function reportMapClick(event: MouseEvent<HTMLAnchorElement>, provider: MapProvider) {
  if (!event.nativeEvent.isTrusted || (event.type === 'auxclick' && event.button !== 1)) return;

  void reportAnonymousStatistic('/api/analytics/guide-map-click', { provider });
}

export default function GuideMapLinks({ links, countClicks }: {
  links: Record<MapProvider, string>;
  countClicks: boolean;
}) {
  return providers.map(({ id, label }) => (
    <a
      key={id}
      href={links[id]}
      data-analytics-action="guide_map"
      rel="nofollow noopener"
      referrerPolicy="strict-origin"
      target="_blank"
      onClick={countClicks ? (event) => reportMapClick(event, id) : undefined}
      onAuxClick={countClicks ? (event) => reportMapClick(event, id) : undefined}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-brand-dark-blue hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue"
    >
      <span className="md:hidden">{label.split('’')[0]}</span>
      <span className="hidden md:inline">{label}</span>
      <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
    </a>
  ));
}
