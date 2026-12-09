import type { FarePreference, FareRouteHighlight, PricedFareRoute } from './fare-contract.ts';

function hasPricedTransit(route: PricedFareRoute): boolean {
  return route.rides.length > 0 && route.totalKurus !== null;
}

export function rankFareRoutes(routes: readonly PricedFareRoute[], preference: FarePreference): PricedFareRoute[] {
  if (preference === 'any') return [...routes];
  return [...routes].sort((a, b) => {
    const price = (a.totalKurus ?? Infinity) - (b.totalKurus ?? Infinity);
    const walking = a.walkingMeters - b.walkingMeters;
    const time = a.durationMinutes - b.durationMinutes;
    const transfers = Math.max(0, a.rides.length - 1) - Math.max(0, b.rides.length - 1);
    if (preference === 'cheapest') {
      const transitPriority = Number(hasPricedTransit(b)) - Number(hasPricedTransit(a));
      return transitPriority || price || time || walking || transfers;
    }
    if (preference === 'comfortable') return transfers || walking || time || price || 0;
    return time || walking || transfers || price || 0;
  });
}

export function highlightFareRoutes(routes: readonly PricedFareRoute[]): PricedFareRoute[] {
  const [cheapest] = rankFareRoutes(routes, 'cheapest');
  const [fastest] = rankFareRoutes(routes, 'fastest');
  const [comfortable] = rankFareRoutes(routes, 'comfortable');

  return routes.map((route) => {
    const highlights: FareRouteHighlight[] = [];
    if (route === cheapest && hasPricedTransit(route)) highlights.push('cheapest');
    if (route === fastest) highlights.push('fastest');
    if (route === comfortable) highlights.push('comfortable');
    return highlights.length > 0 ? { ...route, highlights } : route;
  });
}
