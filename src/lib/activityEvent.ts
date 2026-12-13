type TransitActivity = 'route_search' | 'route_result' | 'map_open' | 'favorite' | 'schedule';

// Only the event name crosses the component boundary, never route or account data.
export function emitTransitActivity(kind: TransitActivity) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('hizliulasim:activity', { detail: kind }));
}
