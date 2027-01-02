import type { TransitMode } from './contracts.ts';

export const transitFarePath = '/ulasim-ucreti-hesaplama';
export const transitFareTitle = 'Ulaşım Ücreti Hesaplama';

export const fareCards = {
  full: 'Tam İstanbulkart',
  student: 'Öğrenci İstanbulkart',
  social: 'Sosyal İstanbulkart',
  student30: '30+ Öğrenci İstanbulkart',
} as const;

export const farePreferences = {
  any: 'Fark etmez',
  cheapest: 'En ucuz',
  comfortable: 'En rahat',
  fastest: 'En hızlı',
} as const;

export const fareWalkingLimits = {
  any: { label: 'Fark etmez', minutes: null },
  less: { label: 'Daha az yürü', minutes: 10 },
  balanced: { label: 'Dengeli', minutes: 20 },
  more: { label: 'Daha fazla yürü', minutes: 40 },
} as const;

export type FareCard = keyof typeof fareCards;
export type FarePreference = keyof typeof farePreferences;
export type FareRouteHighlight = Exclude<FarePreference, 'any'>;
export type FareWalking = keyof typeof fareWalkingLimits;
export type FareVehicle = Exclude<TransitMode, 'walking'> | 'metrobus' | 'marmaray' | 'other';

export interface FareRide {
  vehicle: FareVehicle;
  line: string;
  board: string;
  alight: string;
  stopCount: number;
  boardingMinute: number;
  alightingMinute?: number;
  operator?: string;
  distanceMeters?: number;
  stopIds?: [string, string];
}

export interface FareRoute {
  source: 'local' | 'google';
  durationMinutes: number;
  walkingMinutes: number;
  walkingMeters: number;
  rides: FareRide[];
}

export interface FareQuote {
  totalKurus: number | null;
  fares: FareCharge[];
}

export interface FareRefundQuotes {
  withRefunds: FareQuote;
  withoutMarmarayRefund?: FareQuote;
  withoutMetrobusRefund?: FareQuote;
  withoutRefunds?: FareQuote;
}

export interface PricedFareRoute extends FareRoute, FareQuote {
  highlights?: FareRouteHighlight[];
  fareQuotes?: Record<FareCard, FareRefundQuotes>;
}

export interface FareCharge {
  amountKurus: number | null;
  note?: string;
  estimated?: boolean;
  marmaray?: FareRefund;
  metrobus?: FareRefund;
}

interface FareRefund {
  chargedKurus: number;
  refundKurus: number | null;
}

export interface TransitRouteFare {
  includesMinibus?: boolean;
  effectiveDate: string;
  fullKurus: number | null;
  studentKurus: number | null;
  rides: Array<{ lineCode: string; fullKurus: number | null; studentKurus: number | null; note?: string }>;
  tariff?: { checkedAt: string; fallback: boolean; sourceUrl: string };
}

export interface TransitFareResponse {
  routes: PricedFareRoute[];
  googleAvailable: boolean;
  walkLimitExceeded: boolean;
  tariff: { effectiveDate: string; checkedAt: string; fallback: boolean; sourceUrl: string };
}
