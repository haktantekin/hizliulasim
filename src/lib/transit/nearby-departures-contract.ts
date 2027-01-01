export interface NearbyDeparture {
  lineCode: string;
  direction: string;
  departureAt: string;
  source: 'scheduled' | 'live';
  /** Exact timetable time at the origin, when the intermediate stop is interpolated. */
  plannedOrigin?: { name: string; departureAt: string };
  cancelled?: true;
}

export interface NearbyCancellation {
  lineCode: string;
  origin: string;
  scheduledAt: string;
  message: string;
  sourceUrl: string | null;
}

export interface NearbyDeparturesStop {
  stopId: string;
  stopCode: string | null;
  name: string;
  coordinate: [number, number];
  distanceMeters: number;
  departures: NearbyDeparture[];
  timetable?: 'iett-weekly';
  incompleteSchedule?: true;
  cancellations?: NearbyCancellation[];
  cancellationsUnavailable?: true;
}

export interface NearbyDeparturesResponse {
  stops: NearbyDeparturesStop[];
}

export interface NearbyLiveArrival {
  lineCode: string;
  direction: string;
  estimatedAt: string;
}

export type NearbyLiveStop = { stopCode: string } & (
  { status: 'available'; updatedAt: string; arrivals: NearbyLiveArrival[] }
  | { status: 'unavailable' }
);

export interface NearbyLiveDeparturesResponse {
  stops: NearbyLiveStop[];
}
