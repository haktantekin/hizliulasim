import type { DutyPharmacy } from './duty-pharmacies.ts';

export type TransitCmsPointLayer = 'guides' | 'toilets';
export type TransitPointLayer = TransitCmsPointLayer | 'pharmacies';

export type TransitMapPoint = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  href?: string;
  pharmacy?: DutyPharmacy;
};
