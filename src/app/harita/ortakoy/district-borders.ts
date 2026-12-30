import regions from './district-borders.json' with { type: 'json' };

function contains(ring: number[][], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[j],
      [c, d] = ring[i];
    if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside;
  }
  return inside;
}

// Use the same boundaries when selecting a shortcut or panning across a border.
export function detailDistrict(lng: number, lat: number) {
  return regions.find(
    ({ bounds: [w, s, e, n], rings }) =>
      lng >= w &&
      lng <= e &&
      lat >= s &&
      lat <= n &&
      rings.reduce((inside, ring) => inside !== contains(ring, lng, lat), false),
  )?.district;
}
