type LatLng = { lat: number; lng: number };
type TrackingPair = { from: LatLng; to: LatLng; near: boolean };

export function trackingCamera(pair: TrackingPair, width: number, height: number) {
  const { from, to, near } = pair;
  if (near) return { center: from, zoom: 17 };
  return fitCamera(from, to, width, height, 78);
}

// Use the actual space above the result card. Animated fitBounds calls can
// finish with the previous height when a route and its warnings arrive together.
export function routeCamera(sw: LatLng, ne: LatLng, width: number, height: number) {
  if (sw.lat === ne.lat && sw.lng === ne.lng) return { center: sw, zoom: 15 };
  return fitCamera(sw, ne, width, height, 36);
}

// Google raster tiles use a 256px Mercator world at z0. Keep the bottom
// controls clear and reserve extra horizontal room for the live labels.
function fitCamera(from: LatLng, to: LatLng, width: number, height: number, paddingX: number) {
  if (width <= 0 || height <= 0) return;
  const radians = Math.PI / 180;
  const y = (lat: number) => Math.asinh(Math.tan(lat * radians));
  const dy = Math.abs(y(from.lat) - y(to.lat)) / (2 * Math.PI);
  const dx = Math.abs(from.lng - to.lng) / 360;
  const w = width - 2 * Math.min(paddingX, width * .32);
  const h = height - 2 * Math.min(84, height * .32);
  const scale = Math.min(dx ? w / dx : Infinity, dy ? h / dy : Infinity) / 256;
  const zoom = Math.max(5, Math.min(19, Math.floor(Math.log2(scale))));
  const lat = Math.atan(Math.sinh((y(from.lat) + y(to.lat)) / 2)) / radians;
  return { center: { lat, lng: (from.lng + to.lng) / 2 }, zoom };
}
