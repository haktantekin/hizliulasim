export const cityRestaurantsPath = '/kent-lokantalari';
export const istanbulCityRestaurantsPath = `${cityRestaurantsPath}/istanbul`;
export const cityRestaurantsSourceUrl = 'https://tesislerimiz.ibb.istanbul/kentlokantalari';

export type CityRestaurant = {
  id: string;
  name: string;
  district: string;
  address: string;
  sourceUrl: string;
  mapUrl: string | null;
  phone: string | null;
  hours: string | null;
};

type CityRestaurantsSnapshot = {
  province: 'istanbul';
  sourceUrl: string;
  updatedAt: string;
  restaurants: CityRestaurant[];
};

export type CityRestaurantsCollection = CityRestaurantsSnapshot & { source: 'cms' | 'snapshot' };

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function trustedUrl(value: unknown, host: string): string | null {
  const candidate = text(value);
  if (!candidate) return null;

  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && url.hostname === host
      ? url.href : null;
  } catch {
    return null;
  }
}

export function parseCityRestaurants(value: unknown): CityRestaurantsSnapshot | null {
  if (!isObject(value) || value.province !== 'istanbul' || !Array.isArray(value.restaurants) || !value.restaurants.length) {
    return null;
  }

  const sourceUrl = trustedUrl(value.sourceUrl, 'tesislerimiz.ibb.istanbul');
  const updatedAt = text(value.updatedAt);
  if (!sourceUrl || !updatedAt || !Number.isFinite(Date.parse(updatedAt))) return null;

  const restaurants: CityRestaurant[] = [];
  const ids = new Set<string>();
  for (const row of value.restaurants) {
    if (!isObject(row)) return null;
    const id = text(row.id);
    const name = text(row.name);
    const district = text(row.district);
    const address = text(row.address);
    if (!id || !name || !district || !address || ids.has(id)) return null;
    ids.add(id);
    restaurants.push({
      id, name, district, address,
      sourceUrl: trustedUrl(row.sourceUrl, 'tesislerimiz.ibb.istanbul') ?? sourceUrl,
      mapUrl: trustedUrl(row.mapUrl, 'harita.istanbul'),
      phone: text(row.phone),
      hours: text(row.hours),
    });
  }

  return { province: 'istanbul', sourceUrl, updatedAt, restaurants };
}
