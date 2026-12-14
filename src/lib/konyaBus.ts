import type { EshotBusDetail } from './eshotBus.ts';

export const KONYA_BUS_PATH = '/otobus-hatlari/konya';

export type KonyaBusDetail = EshotBusDetail & { sourceUpdatedAt: string };

export function isKonyaBusCode(code: string): boolean {
  return /^(?=.{1,24}$)[0-9A-Z]+(?:-[0-9A-Z]+)*$/.test(code);
}

export function konyaBusLinePath(code: string): string {
  return `${KONYA_BUS_PATH}/${encodeURIComponent(code.toLowerCase())}`;
}
