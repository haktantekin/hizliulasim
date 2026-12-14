import type { EshotBusLine } from './eshotBus.ts';

export const ADANA_BUS_PATH = '/otobus-hatlari/adana';
export const ADANA_BUS_DAY_GROUPS = ['weekday', 'saturday', 'sunday'] as const;

export type AdanaBusDayGroup = typeof ADANA_BUS_DAY_GROUPS[number];

export interface AdanaBusDeparture {
  time: string;
  note?: string;
  stopCode?: string;
  stopName?: string;
  color?: string;
  colorEndsAt?: string;
}

export interface AdanaBusStop {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  order: number;
}

export interface AdanaBusDirection {
  id: string;
  name: string;
  origin: string;
  destination: string;
  stops: AdanaBusStop[];
  shape: [longitude: number, latitude: number][];
  schedules: Record<AdanaBusDayGroup, AdanaBusDeparture[]>;
  notice?: { title: string; description: string; startsAt?: string; endsAt?: string };
}

export interface AdanaBusDetail extends EshotBusLine {
  directions: AdanaBusDirection[];
  updatedAt: string;
}

export function isAdanaBusCode(code: string): boolean {
  return /^[0-9]{1,4}(?:-[A-Z])?$/.test(code);
}

export function adanaBusLinePath(code: string): string {
  return `${ADANA_BUS_PATH}/${encodeURIComponent(code.toLowerCase())}`;
}
