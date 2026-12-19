import { mobileAgents } from '../mobileDownload.ts';

type Coordinates = { latitude: number; longitude: number };

export function walkingDirectionsLink(
  destination: Coordinates, origin?: Coordinates, userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
) {
  const params = new URLSearchParams({ api: '1' });
  if (origin) params.set('origin', `${origin.latitude},${origin.longitude}`);
  params.set('destination', `${destination.latitude},${destination.longitude}`);
  params.set('travelmode', 'walking');

  // Older Android releases allow maps.google.com but block www.google.com/maps/dir/.
  const webView = mobileAgents.app.test(userAgent);
  const host = webView ? 'maps.google.com' : 'www.google.com';
  return {
    href: `https://${host}/maps/dir/?${params}`,
    target: webView ? '_self' : '_blank',
    rel: 'noopener noreferrer',
  };
}
