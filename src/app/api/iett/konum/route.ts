import { createLiveVehicleHandler, verifyLiveIettSession } from '@/services/iett-live';
import { getHatOtoKonum } from '@/services/iett';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

// The handler already shares in-flight calls and caches each line for 60 s.
// A second stale-while-revalidate cache stamped old GPS positions as fresh.
const getLiveVehicleLocations = createLiveVehicleHandler({
  verifySession: verifyLiveIettSession,
  getLocations: getHatOtoKonum,
}, true);

export async function GET(request: Request) {
  return getLiveVehicleLocations(request);
}
