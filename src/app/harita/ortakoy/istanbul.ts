import type { ISTANBUL_DISTRICTS } from '../../../lib/districts';
import type { Point } from './engine-types';

// Viewpoints, not administrative boundaries. OSM/Protomaps locality points
// with manually chosen views for Bahçelievler and Kağıthane.
export const districts: Record<(typeof ISTANBUL_DISTRICTS)[number], Point> = {
  Adalar: [29.12933, 40.87416],
  Arnavutköy: [28.74124, 41.18447],
  Ataşehir: [29.11351, 40.99294],
  Avcılar: [28.72167, 40.97995],
  Bağcılar: [28.85675, 41.03455],
  Bahçelievler: [28.862, 41.0019],
  Bakırköy: [28.87445, 40.97826],
  Başakşehir: [28.79508, 41.10759],
  Bayrampaşa: [28.91183, 41.03455],
  Beşiktaş: [29.00753, 41.04285],
  Beykoz: [29.09203, 41.13431],
  Beylikdüzü: [28.63728, 41.00382],
  Beyoğlu: [28.97367, 41.02843],
  Büyükçekmece: [28.57975, 41.02165],
  Çatalca: [28.46051, 41.14368],
  Çekmeköy: [29.17392, 41.03516],
  Esenler: [28.88246, 41.03762],
  Esenyurt: [28.68011, 41.03429],
  Eyüpsultan: [28.93273, 41.04784],
  Fatih: [28.94792, 41.01928],
  Gaziosmanpaşa: [28.91224, 41.05784],
  Güngören: [28.87265, 41.02529],
  Kadıköy: [29.02457, 40.9913],
  Kağıthane: [28.9737, 41.0819],
  Kartal: [29.18589, 40.8885],
  Küçükçekmece: [28.7712, 40.99187],
  Maltepe: [29.13109, 40.92475],
  Pendik: [29.23496, 40.87687],
  Sancaktepe: [29.22887, 40.99052],
  Sarıyer: [29.05727, 41.16858],
  Silivri: [28.24817, 41.07424],
  Sultanbeyli: [29.26713, 40.96702],
  Sultangazi: [28.86143, 41.10434],
  Şile: [29.61253, 41.17441],
  Şişli: [28.98316, 41.06379],
  Tuzla: [29.30341, 40.81618],
  Ümraniye: [29.0963, 41.02563],
  Üsküdar: [29.01513, 41.02655],
  Zeytinburnu: [28.90374, 40.98986],
};
export const cityBounds: [Point, Point] = [
  [27.87, 40.73],
  [30.04, 41.64],
];
export const landmarkCenter: Point = [29.03024, 41.049361];
export const detailRadius = 820;
export function inOrtakoy(lng: number, lat: number, zoom: number) {
  return (
    zoom >= 14 && Math.abs(lng - landmarkCenter[0]) < 0.014 && Math.abs(lat - landmarkCenter[1]) < 0.011
  );
}
export function pixelBudget(dpr: number, mobile: boolean) {
  return Math.min(dpr || 1, mobile ? 1.5 : 2);
}

export function insideIstanbulMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  const [[west, south], [east, north]] = cityBounds;
  return latitude >= south && latitude <= north && longitude >= west && longitude <= east;
}
