import snapshot from '../data/ankara-minibus.snapshot.json' with { type: 'json' };
import type { MinibusLine } from './minibusData.ts';
import type { MinibusDistrict } from './minibusDirectory.ts';
import { slugify } from './slugify.ts';

// Dolmuşla identifies routes by slug. It does not supply a public service number.
export const ankaraMinibusLines: MinibusLine[] = snapshot.lines.map(({ name, slug }) => ({
  code: '',
  name,
  slug,
  vehicleType: 'minibus',
  vehicleTypeLabel: 'Minibüs',
  sourceIds: [slug],
}));

export const ankaraMinibusDistricts: MinibusDistrict[] = [
  ...new Set(snapshot.lines.flatMap(line => line.districts)),
].sort((a, b) => a.localeCompare(b, 'tr')).map((name, index) => ({
  id: index + 1,
  name,
  slug: slugify(name),
  cityId: 6,
  cityName: 'Ankara',
  citySlug: 'ankara',
  sourceIds: snapshot.lines.filter(line => line.districts.includes(name)).map(line => line.slug),
  lineIds: [],
}));

export function ankaraMinibusDetail(slug: string) {
  const route = snapshot.lines.find(item => item.slug === slug);
  if (!route) return null;
  return {
    syncedAt: snapshot.generatedAt,
    sourceUrl: snapshot.source + route.slug,
    districts: ankaraMinibusDistricts
      .filter(district => district.sourceIds.includes(slug))
      .map(({ name, slug }) => ({ name, slug })),
    sections: route.sections.map(part => part.map(([lat, lng]) => ({ lat, lng }))),
  };
}
