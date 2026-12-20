import snapshot from '../data/eskisehir-pilot-route-maps.json' with { type: 'json' };
import type { EskisehirMapRoute } from './eskisehirBus.ts';

// Backward compatibility only for snapshots generated before the CMS map importer.
const stops: Record<string, EskisehirMapRoute['stops'][number]> = snapshot.stops;

function pilotRoute(
  id: keyof typeof snapshot.routes,
  direction: EskisehirMapRoute['direction'],
  variant: string,
): EskisehirMapRoute {
  const { origin, destination, polyline, stopIds } = snapshot.routes[id];
  return {
    id,
    direction,
    variant,
    origin,
    destination,
    polyline,
    stops: stopIds.map(stopId => stops[stopId]),
  };
}

const pilotRoutes = {
  '11-siyah': [
    pilotRoute('118215', 'outbound', 'Ömür'),
    pilotRoute('118216', 'return', 'Ömür'),
  ],
  '11-kirmizi': [
    pilotRoute('118219', 'outbound', 'Karacaşehir'),
    pilotRoute('118217', 'return', 'Karacaşehir'),
    pilotRoute('72790', 'outbound', 'Eşenkara'),
    pilotRoute('72791', 'return', 'Eşenkara'),
  ],
};

export function getEskisehirPilotRoutes(slug: string): readonly EskisehirMapRoute[] {
  return slug === '11-siyah' || slug === '11-kirmizi' ? pilotRoutes[slug] : [];
}
