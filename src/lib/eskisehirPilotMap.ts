import snapshot from '../data/eskisehir-pilot-route-maps.json' with { type: 'json' };
import { decodeGooglePolyline } from './transit/walking-route.ts';

type EskisehirPilotStop = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  code?: string;
};

export type EskisehirPilotRoute = {
  id: string;
  direction: 'outbound' | 'return';
  variant: 'Ömür' | 'Karacaşehir' | 'Eşenkara';
  origin: string;
  destination: string;
  shape: [longitude: number, latitude: number][];
  stops: EskisehirPilotStop[];
  sourceUrl: string;
};

const locatorBase = 'https://nimbus.wialon.com/locator/4d5af2578d1f42adabc3165aa4456953';
const stops: Record<string, EskisehirPilotStop> = snapshot.stops;

function pilotRoute(
  id: keyof typeof snapshot.routes,
  direction: EskisehirPilotRoute['direction'],
  variant: EskisehirPilotRoute['variant'],
): EskisehirPilotRoute {
  const { origin, destination, polyline, stopIds } = snapshot.routes[id];
  return {
    id,
    direction,
    variant,
    origin,
    destination,
    shape: decodeGooglePolyline(polyline).map(([latitude, longitude]) => [longitude, latitude]),
    stops: stopIds.map(stopId => stops[stopId]),
    sourceUrl: `${locatorBase}/route/${id}`,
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

export function getEskisehirPilotRoutes(slug: string): readonly EskisehirPilotRoute[] {
  return slug === '11-siyah' || slug === '11-kirmizi' ? pilotRoutes[slug] : [];
}
