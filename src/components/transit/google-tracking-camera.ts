type LatLng = { lat: number; lng: number };
type TrackingPair = { from: LatLng; to: LatLng; near: boolean };

// Google raster tiles use a 256px Mercator world at z0. Compute one
// integer camera before the constructor starts fetching the first tiles.
// The two points are local (less than 2.5 km apart).
export function trackingCamera(pair: TrackingPair, width: number, height: number) {
  const { from, to, near } = pair;
  if (near) return { center: from, zoom: 17 };
  if (width <= 0 || height <= 0) return;
  const radians = Math.PI / 180;
  const y = (lat: number) => Math.asinh(Math.tan(lat * radians));
  const dy = Math.abs(y(from.lat) - y(to.lat)) / (2 * Math.PI);
  const dx = Math.abs(from.lng - to.lng) / 360;
  // Reserve space for the two labels and the map controls. On a small
  // viewport use proportional padding so the pair always has room.
  const w = width - 2 * Math.min(78, width * .32);
  const h = height - 2 * Math.min(84, height * .32);
  const scale = Math.min(dx ? w / dx : Infinity, dy ? h / dy : Infinity) / 256;
  const zoom = Math.max(5, Math.min(19, Math.floor(Math.log2(scale))));
  const lat = Math.atan(Math.sinh((y(from.lat) + y(to.lat)) / 2)) / radians;
  return { center: { lat, lng: (from.lng + to.lng) / 2 }, zoom };
}
