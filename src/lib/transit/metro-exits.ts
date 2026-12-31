import type { Coordinate, TransitLeg } from './contracts.ts';
import { haversineDistanceMeters as distance } from './distance.ts';

type Ride = Extract<TransitLeg, { kind: 'ride' }>;
type Exit = { node: number; label: string; coordinate: Coordinate };

// © OpenStreetMap contributors (ODbL), https://www.openstreetmap.org/copyright
// railway=subway_entrance, public, named/numbered portals only. Cross-checked
// against İBB GetStations M2 station IDs. Do not infer exits by station name.
const portals: Record<string, Exit[]> = {
  'pilot:metro:32': [
    { node: 14256058147, label: '1 · İTÜ', coordinate: [41.1081923, 29.022059] },
    { node: 7798600174, label: '2 · Büyükdere Caddesi', coordinate: [41.1080675, 29.0202663] },
    { node: 2595434580, label: 'Windowist Tower · Plazalar', coordinate: [41.1084536, 29.0200309] },
  ],
  'pilot:metro:33': [
    { node: 7635342554, label: '1 · Atatürk Oto Sanayi', coordinate: [41.1186418, 29.0239069] },
    { node: 2789440531, label: '2 · Orduevi', coordinate: [41.1168214, 29.0248687] },
    { node: 7635342555, label: '3 · Büyükdere Caddesi', coordinate: [41.1170212, 29.0239927] },
  ],
  'pilot:metro:34': [
    { node: 2831649822, label: '1', coordinate: [41.1301964, 29.0254651] },
    { node: 12158218719, label: '2', coordinate: [41.1295198, 29.0254729] },
    { node: 7635342552, label: '3', coordinate: [41.1275083, 29.0251205] },
    { node: 7635342553, label: '4', coordinate: [41.1263702, 29.0257073] },
  ],
  'pilot:metro:35': [
    { node: 4304560595, label: 'Otobüs Durakları', coordinate: [41.1397781, 29.0307651] },
    { node: 7635342550, label: 'Cumhuriyet Mahallesi', coordinate: [41.1401701, 29.0312962] },
  ],
};

// Directional hint only; no real-time gate state or accessible path is implied.
export function suggestedExit(ride: Ride, target?: Coordinate) {
  if (!target || ride.mode !== 'metro' || ride.lineCode !== 'M2' || !ride.alight.stopId) return;
  const options = portals[ride.alight.stopId];
  if (!options || !/^(0[6-9]|1\d|2[0-3]):[0-5]\d$/.test(ride.arrivalTime)) return;
  const direct = distance(ride.alight.coordinate, target);
  if (direct < 70 || direct > 1500) return;
  const [first, second] = options.map(exit => ({ exit, meters: distance(exit.coordinate, target) }))
    .sort((a, b) => a.meters - b.meters);
  if (first.meters >= direct || second.meters - first.meters < 25) return;
  return first.exit;
}
