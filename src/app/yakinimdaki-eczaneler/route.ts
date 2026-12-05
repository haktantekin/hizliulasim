import { permanentRedirect } from 'next/navigation';
import { dutyPharmacyFinderUrl } from '@/lib/transit/duty-pharmacies';

export function GET() {
  permanentRedirect(dutyPharmacyFinderUrl);
}
