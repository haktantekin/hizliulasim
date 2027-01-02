// Raster Maps can expose the destination zoom before the overlay has
// switched to that scale. One degree of projected longitude also works
// during fractional transitions and is invariant under a pan/rebase.
const west = { lat: 41, lng: 28 };
const east = { lat: 41, lng: 29 };
type Projection = { fromLatLngToDivPixel(p: typeof west): { x: number } | null };

export function routeWorldWidth(projection: Projection) {
  const left = projection.fromLatLngToDivPixel(west);
  const right = projection.fromLatLngToDivPixel(east);
  if (!left || !right || !(right.x > left.x)) return;
  return (right.x - left.x) * 360;
}

export function sameRouteScale(previous: number | undefined, current: number) {
  return previous !== undefined && Math.abs(previous - current) < 0.001;
}
