import catalog from '../data/izmir-minibus.snapshot.json' with { type: 'json' };
import type { MinibusLine } from './minibusData.ts';
import type { MinibusDistrict } from './minibusDirectory.ts';
import { slugify } from './slugify.ts';

export const izmirMinibusUpdatedAt = catalog.generatedAt;
export const izmirMinibusLines: MinibusLine[] = catalog.lines.map(({ code, name, slug }) => ({
  code, name, slug, vehicleType: 'minibus', vehicleTypeLabel: 'Minibüs', sourceIds: [code],
}));

export const izmirMinibusDistricts: MinibusDistrict[] = [
  ...new Set(catalog.lines.flatMap(line => line.districts)),
].sort((a, b) => a.localeCompare(b, 'tr')).map((name, index) => ({
  id: index + 1,
  name,
  slug: slugify(name),
  cityId: 35,
  cityName: 'İzmir',
  citySlug: 'izmir',
  sourceIds: catalog.lines.filter(line => line.districts.includes(name)).map(line => line.code),
  lineIds: [],
}));
