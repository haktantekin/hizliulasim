import type { MinibusLine } from './minibusData.ts';

export function minibusLineHeading(line: Pick<MinibusLine, 'code' | 'name' | 'vehicleType'>, citySlug = 'istanbul'): string {
  if (citySlug === 'izmir') return `${line.code} ${line.name} Minibüs Hattı`;
  if (!line.code) return line.name + ' Minibüs Hattı';
  const name = line.vehicleType === 'minibus' ? buildMinibusDetailHeadings(line.name).schedule : line.name;
  return line.code + ' ' + name;
}

export function buildMinibusDetailHeadings(lineName: string) {
  return {
    route: `${lineName} Minibüs Güzergahı`,
    schedule: `${lineName} Minibüs Saatleri`,
    stops: `${lineName} Minibüs Durakları`,
    fare: `${lineName} Minibüs Ne Kadar`,
  };
}
