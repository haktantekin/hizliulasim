import type { DutyPharmacy } from './duty-pharmacies.ts';

export type TransitCmsPointLayer = 'guides' | 'toilets' | 'restaurants';
export type TransitPointLayer = TransitCmsPointLayer | 'pharmacies';

export type TransitMapPoint = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  address?: string;
  href?: string;
  pharmacy?: DutyPharmacy;
};
