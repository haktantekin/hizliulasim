import type { Outcome, Topic } from './statistics.ts';
export type Line = { code: string; name: string; id: string; href: string };
export type Direction = { name: string; stops: string[]; days: Record<string, string[]> };
export type Answer = {
  outcome?: Outcome;
  topic?: Topic;
  text: string;
  links?: { label: string; href: string }[];
  choices?: string[];
  more?: string;
};
export type Mode = 'bus' | 'mini';
export type Context = {
  city: string;
  code?: string;
  publicCode?: string;
  mode?: Mode;
  day?: string;
  when?: string;
  places?: string[];
  stop?: string;
};
export const weekDays = ['Hafta içi', 'Cumartesi', 'Pazar'];
export function fold(value: string) {
  return value
    .toLocaleLowerCase('tr-TR')
    .replaceAll('ı', 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
export function key(value: string) {
  return fold(value).replaceAll(' ', '');
}
