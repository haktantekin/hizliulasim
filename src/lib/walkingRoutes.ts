export const walkingRoutesSlug = 'yuruyus-rotalari';
export const walkingRoutesPath = `/${walkingRoutesSlug}`;
export const walkingRoutesTitle = 'Yürüyüş Rotaları';

export const walkingRouteCities = [
  { slug: 'istanbul', name: 'İstanbul', cmsSlug: 'istanbul-yuruyus-rotalari' },
] as const;

export function walkingRouteCityPath(citySlug: string) {
  return `${walkingRoutesPath}/${citySlug}`;
}

export function walkingRouteCityTitle(cityName: string) {
  return `${cityName} ${walkingRoutesTitle}`;
}
