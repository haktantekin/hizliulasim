export type TransitPointLayer = 'guides' | 'toilets';

export type TransitMapPoint = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  href?: string;
};
