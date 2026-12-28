'use client';

import { Bell } from 'lucide-react';
import { readFavoriteBus } from '@/lib/transit/favorite-bus';
import type { SavedTransitStop } from '@/lib/transit/saved-transit';

export const openAlert = 'hu-stop-alert-open';

export function openStopAlert(stop: SavedTransitStop) {
  window.dispatchEvent(new CustomEvent(openAlert, { detail: stop }));
}

export default function StopAlertButton({ stop }: { stop: SavedTransitStop }) {
  if (!stop.stopCode || !/^\d{1,12}$/.test(stop.stopCode)) return null;
  const bus = readFavoriteBus(stop);
  const label = bus ? bus.lineCode + ' ' + bus.direction + ' yönü · ' : '';
  return (
    <button type="button" aria-haspopup="dialog" title="Otobüs yaklaşma bildirimi"
      aria-label={label + stop.name + ' (' + stop.stopCode + ') için yaklaşma bildirimi'}
      className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-brand-dark-blue hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
      onClick={() => openStopAlert(stop)}>
      <Bell aria-hidden className="size-[18px]" />
    </button>
  );
}
