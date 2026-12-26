import { getVenueDirectory } from '../../../lib/server/venueDirectory.ts';

export const runtime = 'nodejs';

export function GET() {
  return getVenueDirectory('istanbul');
}
