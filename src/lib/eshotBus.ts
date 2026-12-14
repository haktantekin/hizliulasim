export const IZMIR_BUS_PATH = '/otobus-hatlari/izmir';

export interface EshotBusLine {
  code: string;
  name: string;
  origin: string;
  destination: string;
}

interface EshotStop {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  order: number;
}

export interface EshotDirection {
  id: string;
  origin?: string;
  destination: string;
  stops: EshotStop[];
  shape: [longitude: number, latitude: number][];
  sharedShape?: boolean;
  departures: Record<string, string[]>;
}

export interface EshotBusDetail extends EshotBusLine {
  directions: EshotDirection[];
}

export function isEshotLineCode(code: string): boolean {
  return /^[0-9]{1,4}$/.test(code);
}

export function izmirBusLinePath(code: string): string {
  return `${IZMIR_BUS_PATH}/${encodeURIComponent(code)}`;
}
