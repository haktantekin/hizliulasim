import snapshot from '../data/izmir-minibus-details.snapshot.json' with { type: 'json' };
import { izmirMinibusDistricts } from './izmirMinibus.ts';

export type IzmirMinibusRoute = {
  title: string;
  direction: string;
  description: string;
  shape: number;
};

type RecordData = {
  routes: IzmirMinibusRoute[];
  shapes: string[];
  fares: Array<{ label: string; amount: number }>;
};

// Keep the citywide geometry on the server. Only the selected line crosses the client boundary.
const details: Record<string, RecordData> = snapshot;
export function getIzmirMinibusDetail(code: string) {
  if (!Object.hasOwn(details, code)) return null;
  return {
    ...details[code],
    districts: izmirMinibusDistricts.filter(d => d.sourceIds.includes(code))
      .map(({ name, slug }) => ({ name, slug })),
  };
}

export type IzmirMinibusDetail = NonNullable<ReturnType<typeof getIzmirMinibusDetail>>;
