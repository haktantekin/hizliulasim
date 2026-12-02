export interface NearbyDeparture {
  lineCode: string;
  direction: string;
  departureAt: string;
  source: 'scheduled' | 'live';
}

export interface NearbyDeparturesStop {
  stopId: string;
  stopCode: string | null;
  name: string;
  coordinate: [number, number];
  distanceMeters: number;
  departures: NearbyDeparture[];
}

export interface NearbyDeparturesResponse {
  stops: NearbyDeparturesStop[];
}
