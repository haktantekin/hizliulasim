import type { DutyPharmacy } from './duty-pharmacies.ts';

export type TransitCmsPointLayer = 'guides' | 'toilets' | 'restaurants' | 'parking';
export type TransitPointLayer = TransitCmsPointLayer | 'pharmacies' | 'fuel' | 'atms' | 'clinics' | 'cargo' | 'wifi' | 'bread' | 'taxi' | 'market' | 'library' | 'cafes' | 'work';

export type TransitMapPoint = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  address?: string;
  href?: string;
  pharmacy?: DutyPharmacy;
  drivingOnly?: boolean;
  canRoute?: boolean;
};
