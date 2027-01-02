import { ISTANBUL_DISTRICTS } from '../districts.ts';
import type { Coordinate } from './contracts.ts';
import { haversineDistanceMeters } from './distance.ts';
import type { Mobility } from './mobility.ts';
import type { MobilityPath } from './mobility-network.ts';

export type ReviewWalk = [district: string, origin: Coordinate, destination: Coordinate];

// Both endpoints of each fixture were checked against the district polygon
// in the same OSM extract. These exercise coverage, not access certification.
export const districtWalks: Record<(typeof ISTANBUL_DISTRICTS)[number], [Coordinate, Coordinate]> = {
  Adalar: [[40.87416, 29.12931], [40.87492, 29.13336]],
  Arnavutköy: [[41.18467, 28.74109], [41.18602, 28.7375]],
  Ataşehir: [[40.99281, 29.11459], [40.99434, 29.11845]],
  Avcılar: [[40.97992, 28.72167], [40.98222, 28.72559]],
  Bağcılar: [[41.03515, 28.85687], [41.03657, 28.86066]],
  Bahçelievler: [[41.00214, 28.86194], [41.00527, 28.86394]],
  Bakırköy: [[40.97832, 28.87442], [40.98043, 28.87838]],
  Başakşehir: [[41.10775, 28.79447], [41.10951, 28.79521]],
  Bayrampaşa: [[41.03453, 28.91176], [41.03787, 28.91171]],
  Beşiktaş: [[41.04283, 29.00785], [41.04488, 29.01161]],
  Beykoz: [[41.1343, 29.09203], [41.13642, 29.09601]],
  Beylikdüzü: [[41.00346, 28.63635], [41.00627, 28.63468]],
  Beyoğlu: [[41.02847, 28.9738], [41.03015, 28.97787]],
  Büyükçekmece: [[41.02163, 28.57973], [41.02448, 28.58228]],
  Çatalca: [[41.14362, 28.46046], [41.14574, 28.46434]],
  Çekmeköy: [[41.03514, 29.17398], [41.03721, 29.17815]],
  Esenler: [[41.03758, 28.88246], [41.03898, 28.88442]],
  Esenyurt: [[41.03433, 28.68015], [41.03621, 28.68388]],
  Eyüpsultan: [[41.0478, 28.93272], [41.0497, 28.93402]],
  Fatih: [[41.01921, 28.94786], [41.0211, 28.95168]],
  Gaziosmanpaşa: [[41.05777, 28.91221], [41.05991, 28.91618]],
  Güngören: [[41.02524, 28.87257], [41.02748, 28.8769]],
  Kadıköy: [[40.9912, 29.02471], [40.99327, 29.02879]],
  Kağıthane: [[41.08191, 28.97394], [41.08456, 28.9764]],
  Kartal: [[40.88845, 29.1859], [40.8902, 29.19025]],
  Küçükçekmece: [[40.99194, 28.77144], [40.99352, 28.7754]],
  Maltepe: [[40.92468, 29.13109], [40.92673, 29.13496]],
  Pendik: [[40.87685, 29.2349], [40.8788, 29.23871]],
  Sancaktepe: [[40.99019, 29.22907], [40.99234, 29.23286]],
  Sarıyer: [[41.16866, 29.05718], [41.17152, 29.06074]],
  Silivri: [[41.0742, 28.24821], [41.0727, 28.2521]],
  Sultanbeyli: [[40.96706, 29.2671], [40.96888, 29.27141]],
  Sultangazi: [[41.10396, 28.86155], [41.10652, 28.86548]],
  Şile: [[41.17398, 29.60965], [41.17623, 29.6165]],
  Şişli: [[41.06354, 28.98343], [41.06575, 28.98701]],
  Tuzla: [[40.81616, 29.30344], [40.81821, 29.30772]],
  Ümraniye: [[41.02561, 29.09632], [41.02751, 29.10063]],
  Üsküdar: [[41.02651, 29.0161], [41.02849, 29.01916]],
  Zeytinburnu: [[40.98995, 28.90377], [40.99184, 28.90761]],
};

// Regression probes only. User routes are computed on the entire local graph.
export const originalSeven: ReviewWalk[] = [
  ['Arnavutköy', [41.18467, 28.74109], [41.18652, 28.74487]],
  ['Bahçelievler', [41.00214, 28.86194], [41.00368, 28.86632]],
  ['Başakşehir', [41.10775, 28.79447], [41.10954, 28.79961]],
  ['Bayrampaşa', [41.03453, 28.91176], [41.03637, 28.91568]],
  ['Beylikdüzü', [41.00346, 28.63635], [41.00634, 28.64109]],
  ['Büyükçekmece', [41.02163, 28.57973], [41.02376, 28.58368]],
  ['Silivri', [41.0742, 28.24821], [41.07706, 28.25037]],
];
export const districtSamples: ReviewWalk[] = ISTANBUL_DISTRICTS.map(name => [name, ...districtWalks[name]]);
// In seven districts the first and second samples start together but finish on different streets.
export const reviewWalks = [...districtSamples, ...originalSeven];
export const reviewProfiles = ['wheelchair', 'stroller'] as const;
export const reviewFile = '.tmp/istanbul-walks/current.json';
export const hour = 3_600_000;
export const reviewInterval = 6 * hour;
export const reviewVersion = 7;
// Daily extract plus two six-hour polling windows.
export const maxSourceAge = 36 * hour;
export const reviewCount = reviewWalks.length * reviewProfiles.length;

type Result = {
  district: string;
  profile: Mobility;
  origin: Coordinate;
  destination: Coordinate;
  state: 'no_route' | 'verified' | 'preview' | 'unconfirmed';
  path?: MobilityPath;
};
export type Review = {
  version: number;
  checked: number;
  osmDate: string;
  results: Result[];
};

export function samePosition(a: Coordinate, b: Coordinate) {
  return a[0] === b[0] && a[1] === b[1];
}

export function verifiedWalk(path: MobilityPath, origin: Coordinate, destination: Coordinate, profile: Mobility) {
  const { coordinates, mobility } = path;
  return mobility.profile === profile && !mobility.sidewalkGaps && mobility.steepMeters === 0 &&
    mobility.approachMeters <= 2 && path.meters > 0 && path.seconds > 0 &&
    coordinates.length > 1 && haversineDistanceMeters(origin, coordinates[0]) <= 2 &&
    haversineDistanceMeters(destination, coordinates.at(-1)!) <= 2 &&
    mobility.turns.length > 0 && mobility.turns.every((turn, i, turns) =>
      turn.start === (i ? turns[i - 1].end : 0) && turn.end > turn.start &&
      (i !== turns.length - 1 || turn.end === coordinates.length - 1));
}

export function reviewResult(review: Review, [name, from, to]: ReviewWalk, profile: Mobility) {
  return review.results.find(r => r.district === name && r.profile === profile &&
    samePosition(from, r.origin) && samePosition(to, r.destination));
}

export function freshReview(review: Review, now: number) {
  const date = Date.parse(review.osmDate);
  return review.version === reviewVersion && review.checked <= now && now - review.checked < reviewInterval + hour &&
    date <= review.checked && now - date < maxSourceAge;
}

export function reviewedPath(review: Review, walk: ReviewWalk, profile: Mobility, now: number) {
  if (!freshReview(review, now) || review.results.length !== reviewCount) return;
  const match = reviewResult(review, walk, profile);
  if (!match) return;
  const { state, path } = match;
  if (state === 'no_route' || state === 'unconfirmed') return null;
  if (state === 'verified' && path?.mobility.verified && verifiedWalk(path, walk[1], walk[2], profile)) return path;
  if (state === 'preview' && path?.mobility.profile === profile &&
      (path.mobility.sidewalkGaps?.length || path.mobility.steepMeters > 0) &&
      !path.mobility.verified && !path.mobility.turns.length) return path;
}
